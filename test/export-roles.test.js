const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, PermissionsBitField, PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const { exportRoles } = require('../src/export-roles');
function fixture(admin=true) {
 const events=[], roles=new Collection();
 for(let n=0;n<250;n++)roles.set(String(n),{id:String(n),name:n===0?'@everyone':`  🚓 Role ${n} | 名称  `,position:n,comparePositionTo(other){return this.position-other.position;}});
 const i={guildId:'server',inGuild:()=>true,memberPermissions:new PermissionsBitField(admin?P.Administrator:P.ManageRoles),guild:{roles:{fetch:async()=>{events.push('fetch');return roles;}}},reply:async p=>events.push(p),deferReply:async p=>{events.push('defer');assert.equal(p.flags,MessageFlags.Ephemeral);},editReply:async p=>events.push(p)};
 return {i,events,roles};
}
test('export is admin restricted in registration and at runtime',async()=>{
 const command=require('../src/commands').commands.find(c=>c.name==='exportroles').toJSON();
 assert.equal(command.default_member_permissions,String(P.Administrator));
 const f=fixture(false);await exportRoles(f.i);assert.equal(f.events.length,1);assert.equal(f.events[0].flags,MessageFlags.Ephemeral);assert.match(f.events[0].content,/Administrator/);
});
test('private UTF-8 export preserves every exact name and ID without truncating long lists',async()=>{
 const f=fixture();await exportRoles(f.i);assert.deepEqual(f.events.slice(0,2),['defer','fetch']);const result=f.events[2],file=result.files[0];
 assert.equal(file.name,'roles-server.txt');const text=file.attachment.toString('utf8');assert.ok(text.length>2000);
 for(const r of f.roles.values())assert.ok(text.includes(`Role name: ${r.name}\nRole ID: ${r.id}\n`));
 assert.ok(text.startsWith(`Role name: ${f.roles.get('249').name}\n`));assert.deepEqual(result.allowedMentions,{parse:[]});
});
test('fetch failures produce a private safe error without raw API details',async()=>{const f=fixture();f.i.guild.roles.fetch=async()=>{throw Error('sensitive request details');};await exportRoles(f.i);assert.equal(f.events[0],'defer');assert.match(f.events[1].content,/Unable to export/);assert.ok(!f.events[1].content.includes('sensitive'));});
