const { randomInt, randomBytes, timingSafeEqual } = require('node:crypto');
const { deflateSync } = require('node:zlib');
const { AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits } = require('discord.js');
const c = require('../config.json');

const digits = [
  '01110 10001 10011 10101 11001 10001 01110', '00100 01100 00100 00100 00100 00100 01110',
  '01110 10001 00001 00010 00100 01000 11111', '11110 00001 00001 01110 00001 00001 11110',
  '00010 00110 01010 10010 11111 00010 00010', '11111 10000 10000 11110 00001 00001 11110',
  '01110 10000 10000 11110 10001 10001 01110', '11111 00001 00010 00100 01000 01000 01000',
  '01110 10001 10001 01110 10001 10001 01110', '01110 10001 10001 01111 00001 00001 01110'
].map(x => x.split(' '));
function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) { crc ^= byte; for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type), size = Buffer.alloc(4), crc = Buffer.alloc(4);
  size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, crc]);
}
function captchaImage(code) {
  const width = 250, height = 86, pixels = Buffer.alloc(width * height, 245);
  const dot = (x,y,v) => { x=Math.round(x); y=Math.round(y); if(x>=0&&x<width&&y>=0&&y<height) pixels[y*width+x]=v; };
  for (let n=0;n<1800;n++) dot(randomInt(width),randomInt(height),randomInt(145,230));
  for (let line=0;line<5;line++) {
    const y=randomInt(8,height-8), slope=randomInt(-18,19);
    for(let x=0;x<width;x++) dot(x,y+slope*x/width,randomInt(120,180));
  }
  [...code].forEach((digit,index) => {
    const x0=12+index*46, y0=randomInt(13,22), skew=randomInt(-3,4);
    digits[Number(digit)].forEach((row,y) => [...row].forEach((bit,x) => {
      if(bit==='1') for(let dy=0;dy<6;dy++) for(let dx=0;dx<6;dx++) dot(x0+x*6+dx+skew*y/6,y0+y*6+dy,randomInt(20,48));
    }));
  });
  const raw=Buffer.alloc((width+1)*height);
  for(let y=0;y<height;y++) pixels.copy(raw,y*(width+1)+1,y*width,(y+1)*width);
  const ihdr=Buffer.alloc(13); ihdr.writeUInt32BE(width,0); ihdr.writeUInt32BE(height,4); ihdr[8]=8;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const challenges = new Map(), attempts = new Map();
const lifetime = 5 * 60 * 1000;
let nameQueue=Promise.resolve();
const numberedGuilds=new Set();
function withNameLock(task) {
  const result=nameQueue.then(task);
  nameQueue=result.catch(()=>{});
  return result;
}
function allocateNumber(guild, member, saved) {
  const used=new Set(Object.entries(saved).filter(([id])=>id!==member.id).map(([,number])=>number));
  for(const other of guild.members.cache.values()) {
    if(other.id===member.id) continue;
    const match=other.nickname?.match(/^\[(\d{4})\]/);
    if(match) used.add(match[1]);
  }
  if(saved[member.id]&&!used.has(saved[member.id])) return saved[member.id];
  const start=randomInt(10000);
  for(let offset=0;offset<10000;offset++) {
    const candidate=String((start+offset)%10000).padStart(4,'0');
    if(!used.has(candidate)) return candidate;
  }
  throw Error('All four digit collar numbers are in use. Contact management.');
}
async function setRoleplayName(member, first, last) {
  first=first.trim(); last=last.trim().replace(/\s+/g,' ');
  const valid=/^[\p{L}\p{M}][\p{L}\p{M}'’ -]*$/u;
  if(!valid.test(first)||!valid.test(last)) throw Error('Use letters, spaces, apostrophes or hyphens for your roleplay name.');
  const db=require('./database');
  return withNameLock(async()=>{
    if(member.roles.cache.has(c.investigationRoleId)) throw Error('Members under investigation cannot be verified.');
    if(!member.manageable) throw Error('The bot cannot change your nickname. Ask management to check its role position.');
    const guild=member.guild;
    if(!numberedGuilds.has(guild.id)) { await guild.members.fetch(); numberedGuilds.add(guild.id); }
    const saved=db.getGuildConfig(guild.id).verificationNumbers||{};
    const number=allocateNumber(guild,member,saved);
    const nickname=`[${number}] ${Array.from(first)[0].toLocaleUpperCase()}. ${last}`;
    if(nickname.length>32) throw Error('Your last name is too long for the Discord nickname. Try a shorter version.');
    await db.editGuildConfig(guild.id,g=>({...g,verificationNumbers:{...g.verificationNumbers,[member.id]:number}}));
    await member.setNickname(nickname,'Roleplay verification');
    await grant(member,'CAPTCHA and roleplay name verification');
    return nickname;
  });
}
async function numberExistingMembers(guild) {
  const db=require('./database');
  if(db.getGuildConfig(guild.id).verificationDisplayNameMigrationDone) return;
  const members=await guild.members.fetch();
  numberedGuilds.add(guild.id);
  let changed=0,skipped=0,failed=0;
  for(const member of members.values()) {
    if(member.user.bot||!member.roles.cache.has(c.verifiedRoleId)||member.roles.cache.has(c.investigationRoleId)) continue;
    if(!member.manageable) { skipped++; continue; }
    try {
      await withNameLock(async()=>{
        const original=member.nickname || member.user.globalName || member.user.username;
        if(!original||/^\[\d{4}\]/.test(original)) return;
        const saved=db.getGuildConfig(guild.id).verificationNumbers||{};
        const number=allocateNumber(guild,member,saved);
        const prefix=`[${number}] `;
        let base=original;
        while((prefix+base).length>32) base=Array.from(base).slice(0,-1).join('');
        // Save the full original before changing a nickname that may need truncation.
        await db.editGuildConfig(guild.id,g=>({...g,verificationNumbers:{...g.verificationNumbers,[member.id]:number},
          verificationOriginalNicknames:{...g.verificationOriginalNicknames,[member.id]:g.verificationOriginalNicknames?.[member.id]||original}}));
        await member.setNickname(prefix+base,'Assign collar number to verified member');
        changed++;
      });
    } catch(error) { failed++; console.error('Verified nickname migration:',member.id,error.code||error.message); }
  }
  if(failed) throw Error(`${failed} nickname updates failed. Migration will retry.`);
  await db.editGuildConfig(guild.id,g=>({...g,verificationNumberMigrationDone:true,verificationDisplayNameMigrationDone:true}));
  console.log(`Verified nickname migration complete. Updated ${changed}, skipped ${skipped} without role access.`);
}
function prune() {
  const now=Date.now();
  for(const [key,value] of challenges) if(value.expires<now) challenges.delete(key);
  for(const [key,value] of attempts) if(value.expires<now) attempts.delete(key);
}
async function grant(member, reason) {
  if(member.user.bot) throw Error('Bots cannot be verified.');
  if(member.roles.cache.has(c.investigationRoleId)) throw Error('Members under investigation cannot be verified.');
  const role=await member.guild.roles.fetch(c.verifiedRoleId);
  if(!role||!role.editable||role.managed||role.permissions.has(PermissionFlagsBits.Administrator)) throw Error('The verification role is unavailable. Ask management to check the bot role position.');
  if(!member.roles.cache.has(role.id)) await member.roles.add(role,reason);
}
async function handle(i) {
  prune();
  const key=`${i.guildId}:${i.user.id}`;
  if(i.isChatInputCommand() && i.commandName==='manualverify') {
    const actor=await i.guild.members.fetch(i.user.id);
    if(!c.ownership.some(id=>actor.roles.cache.has(id))) throw Error('Only Ownership can manually verify members.');
    await i.deferReply({ephemeral:true});
    const member=await i.guild.members.fetch(i.options.getUser('user',true).id);
    await grant(member,`Manual verification by ${i.user.id}`);
    return i.editReply(`Verified ${member.user.tag}.`);
  }
  if(i.isButton() && i.customId==='verify:complete') {
    await i.deferReply({ephemeral:true});
    const member=await i.guild.members.fetch(i.user.id);
    if(member.roles.cache.has(c.verifiedRoleId)) return i.editReply('You are already verified.');
    if(member.roles.cache.has(c.investigationRoleId)) return i.editReply('Verification is unavailable while you are under investigation.');
    const count=attempts.get(key)||{count:0,expires:Date.now()+lifetime};
    if(count.count>=5) return i.editReply('Too many attempts. Please try again in five minutes.');
    count.count++; attempts.set(key,count);
    for(const [id,value] of challenges) if(value.key===key) challenges.delete(id);
    const id=randomBytes(16).toString('hex'), code=Array.from({length:5},()=>String(randomInt(10))).join('');
    challenges.set(id,{key,code,expires:Date.now()+lifetime});
    return i.editReply({content:'Enter the five digits shown in the image. This challenge expires in five minutes.',
      files:[new AttachmentBuilder(captchaImage(code),{name:'captcha.png'})],
      components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`captcha:open:${id}`).setLabel('Enter code').setStyle(ButtonStyle.Primary))]});
  }
  if(i.isButton() && i.customId.startsWith('captcha:open:')) {
    const id=i.customId.split(':')[2], challenge=challenges.get(id);
    if(!challenge||challenge.key!==key) return i.reply({content:'This challenge expired. Press Verify again.',ephemeral:true});
    return i.showModal(new ModalBuilder().setCustomId(`captcha:answer:${id}`).setTitle('Verification CAPTCHA')
      .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('code').setLabel('Five digits from the image').setStyle(TextInputStyle.Short).setMinLength(5).setMaxLength(5).setRequired(true))));
  }
  if(i.isModalSubmit() && i.customId.startsWith('captcha:answer:')) {
    await i.deferReply({ephemeral:true});
    const id=i.customId.split(':')[2], challenge=challenges.get(id);
    if(!challenge||challenge.key!==key) return i.editReply('This challenge expired. Press Verify again.');
    if(!challenge.code) return i.editReply('This CAPTCHA has already been completed. Press Verify again.');
    const answer=Buffer.from(i.fields.getTextInputValue('code')), expected=Buffer.from(challenge.code);
    if(answer.length!==expected.length||!timingSafeEqual(answer,expected)) {
      challenges.delete(id);
      return i.editReply('Incorrect code. Press Verify again for a new challenge.');
    }
    delete challenge.code;
    challenge.passed=true;
    return i.editReply({content:'CAPTCHA passed. Enter your roleplay first and last name to finish verification.',files:[],attachments:[],
      components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`captcha:name:${id}`).setLabel('Enter roleplay name').setStyle(ButtonStyle.Primary))]});
  }
  if(i.isButton() && i.customId.startsWith('captcha:name:')) {
    const id=i.customId.split(':')[2], challenge=challenges.get(id);
    if(!challenge||challenge.key!==key||!challenge.passed) return i.reply({content:'This verification expired. Press Verify again.',ephemeral:true});
    return i.showModal(new ModalBuilder().setCustomId(`captcha:finish:${id}`).setTitle('Roleplay name')
      .addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('first').setLabel('Roleplay first name').setStyle(TextInputStyle.Short).setMaxLength(40).setRequired(true)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('last').setLabel('Roleplay last name').setStyle(TextInputStyle.Short).setMaxLength(22).setRequired(true))));
  }
  if(i.isModalSubmit() && i.customId.startsWith('captcha:finish:')) {
    await i.deferReply({ephemeral:true});
    const id=i.customId.split(':')[2], challenge=challenges.get(id);
    if(!challenge||challenge.key!==key||!challenge.passed) return i.editReply('This verification expired. Press Verify again.');
    challenges.delete(id);
    const nickname=await setRoleplayName(await i.guild.members.fetch(i.user.id),i.fields.getTextInputValue('first'),i.fields.getTextInputValue('last'));
    attempts.delete(key);
    return i.editReply(`You are verified. Your nickname is now **${nickname}**.`);
  }
}
module.exports={handle,numberExistingMembers};
