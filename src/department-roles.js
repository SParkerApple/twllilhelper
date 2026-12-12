const {EmbedBuilder,PermissionFlagsBits:P}=require('discord.js');
const c=require('../config.json');
const {globalRoleIds,departments}=require('./department-role-rules');

const has=(member,ids)=>ids.some(id=>member.roles.cache.has(id));
const allDepartmentRoles=[...new Set(departments.flatMap(d=>d.roles))];

function authorization(member){
  if(has(member,globalRoleIds))return {roleIds:allDepartmentRoles,scope:'Server Management'};
  const allowed=new Set();let scope='';
  for(const department of departments){
    if(has(member,department.service)){
      for(const id of department.roles)allowed.add(id);
      scope=scope||`${department.key} Service Command`;
      continue;
    }
    for(const unit of department.units||[]){
      if(has(member,unit.command)){
        for(const id of unit.roles)allowed.add(id);
        scope=scope||`${department.key} ${unit.name} Command`;
      }else if(department.officerRanks&&has(member,department.officerRanks)&&has(member,unit.members)){
        for(const id of unit.qualifications||[])allowed.add(id);
        scope=scope||`${department.key} ${unit.name} qualification access`;
      }
    }
  }
  return {roleIds:[...allowed],scope};
}

async function handle(i,audit){
  await i.deferReply({ephemeral:true});
  const actor=i.member?.roles?.cache?i.member:await i.guild.members.fetch(i.user.id);
  const target=i.options.getUser('member',true);
  const action=i.options.getString('action',true);
  const role=i.options.getRole('role',true);
  if(target.bot)throw Error('This command can only assign roles to server members, not bots.');
  const access=authorization(actor);
  if(!access.roleIds.includes(role.id))throw Error(access.scope?'Your command access does not include that role.':'You do not have a department or unit command role for this command.');
  if(!role.editable||role.managed||role.id===i.guild.id||role.permissions.has(P.Administrator))throw Error('That role cannot be safely assigned by the bot. Check its position and permissions.');
  const member=await i.guild.members.fetch(target.id);
  const already=member.roles.cache.has(role.id);
  if(action==='add'&&already)return i.editReply(`${target} already has **${role.name}**.`);
  if(action==='remove'&&!already)return i.editReply(`${target} does not have **${role.name}**.`);
  if(action==='add')await member.roles.add(role,'Department role assignment by '+i.user.tag);
  else await member.roles.remove(role,'Department role removal by '+i.user.tag);
  const verb=action==='add'?'assigned to':'removed from';
  await i.editReply(`**${role.name}** was ${verb} ${target}.`);
  const embed=new EmbedBuilder().setColor(action==='add'?0x2ecc71:0xe67e22).setTitle(`Department role ${action==='add'?'assigned':'removed'}`).addFields(
    {name:'Member',value:`<@${target.id}> (${target.id})`},
    {name:'Role',value:`${role.name} (${role.id})`},
    {name:'Action by',value:`<@${i.user.id}>`},
    {name:'Authority used',value:access.scope||'Server Management'}
  ).setTimestamp();
  void audit.enqueue(i.guild,{channelId:c.channels.roles,payload:{embeds:[embed]},idempotencyKey:`department-role:${i.id}`}).catch(e=>console.warn('Department role audit:',e.code||e.message));
}

module.exports={handle,authorization};
