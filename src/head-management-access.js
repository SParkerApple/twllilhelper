const {OverwriteType,PermissionFlagsBits:P,Routes}=require('discord.js');
const c=require('../config.json');
const SOURCE='1566156659204563014';
const TARGETS=['1581077142173782056','1581379503849218130'];

function createHeadManagementAccess({client}){
  const pending=new Set();let flushing=false;
  const queue=channel=>{if(channel?.guild?.id===c.guildId&&channel.permissionOverwrites&&!channel.isThread?.())pending.add(channel.id);};
  async function apply(channel){
    if(!channel?.permissionOverwrites||channel.isThread?.())return;
    const source=channel.permissionOverwrites.cache.get(SOURCE);
    let allow,deny;
    if(source){
      allow=source.allow.bitfield&~P.Administrator;deny=source.deny.bitfield&~P.Administrator;
    }else{
      // Some channels inherit Management access (or receive it from the role's
      // server permissions), so they have no direct Management overwrite to copy.
      const role=channel.guild.roles.cache.get(SOURCE)||await channel.guild.roles.fetch(SOURCE);
      const effective=channel.permissionsFor(role);
      if(!effective)return;
      allow=effective.bitfield&~P.Administrator;deny=0n;
    }
    for(const id of TARGETS){
      const current=channel.permissionOverwrites.cache.get(id);
      if(current?.allow.bitfield===allow&&current?.deny.bitfield===deny)continue;
      await client.rest.put(Routes.channelPermission(channel.id,id),{body:{type:OverwriteType.Role,allow:String(allow),deny:String(deny)},reason:'Mirror Server Management channel access to Head of Management and Senior Management'});
    }
  }
  async function reconcile(guild){
    const roles=await guild.roles.fetch();for(const id of [SOURCE,...TARGETS])if(!roles.has(id))throw Error(`Configured management access role ${id} was not found.`);
    const channels=await guild.channels.fetch();for(const channel of channels.values())await apply(channel);return true;
  }
  async function flush(guild){if(flushing||!pending.size)return;flushing=true;try{for(const id of [...pending]){pending.delete(id);try{const channel=await guild.channels.fetch(id);await apply(channel);}catch(error){if(error.code!==10003)pending.add(id);console.warn('Head/Senior Management channel access:',id,error.code||error.message);}}}finally{flushing=false;}}
  function install(){client.on('channelCreate',queue);client.on('channelUpdate',(_,channel)=>{queue(channel);for(const child of channel.children?.cache?.values?.()||[])queue(child);});client.on('roleUpdate',(_,role)=>{if(role.id===SOURCE&&role.guild.id===c.guildId)for(const channel of role.guild.channels.cache.values())queue(channel);});}
  return {install,reconcile,flush};
}
module.exports={createHeadManagementAccess,SOURCE,TARGETS};
