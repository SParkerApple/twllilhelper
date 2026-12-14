const {OverwriteType,PermissionFlagsBits:P,Routes}=require('discord.js');
const c=require('../config.json');
const privateTickets=require('./private-ticket-access');
const SOURCE='1566156659204563014';
const TARGETS=['1581077142173782056','1581379503849218130'];
const OWNERSHIP_CATEGORY=c.categories.ownership;
const STAFF_PERMISSIONS=[P.ManageRoles,P.ModerateMembers,P.KickMembers,P.BanMembers];

function createHeadManagementAccess({client,db}){
  const pending=new Set();let flushing=false;
  const queue=channel=>{if(channel?.guild?.id===c.guildId&&channel.permissionOverwrites&&!channel.isThread?.())pending.add(channel.id);};
  async function apply(channel){
    if(!channel?.permissionOverwrites||channel.isThread?.())return;
    if(privateTickets.isDepartmentTicket(channel,db)){
      await privateTickets.removeRoleOverwrites(channel,TARGETS,'Keep department command tickets restricted to their command teams');
      return;
    }
    const ownershipChannel=channel.id===OWNERSHIP_CATEGORY||channel.parentId===OWNERSHIP_CATEGORY;
    if(ownershipChannel){
      for(const id of TARGETS){
        const current=channel.permissionOverwrites.cache.get(id),allow=0n,deny=P.ViewChannel;
        if(current?.allow.bitfield===allow&&current?.deny.bitfield===deny)continue;
        await client.rest.put(Routes.channelPermission(channel.id,id),{body:{type:OverwriteType.Role,allow:String(allow),deny:String(deny)},reason:'Keep Head and Senior Management out of Ownership channels'});
      }
      return;
    }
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
    let roleUpdateFailed=false;
    for(const id of TARGETS){
      const role=roles.get(id),permissions=role.permissions.remove(P.Administrator).add(...STAFF_PERMISSIONS);
      if(role.permissions.bitfield!==permissions.bitfield){
        try{await role.setPermissions(permissions,'Grant Head/Senior Management role assignment and moderation permissions without Administrator');}
        catch(error){roleUpdateFailed=true;console.warn('Head/Senior Management role permissions:',id,error.code||error.message);}
      }
    }
    const channels=await guild.channels.fetch(),list=[...channels.values()],failures=[];for(let offset=0;offset<list.length;offset+=8)await Promise.all(list.slice(offset,offset+8).map(async channel=>{try{await apply(channel);}catch(error){pending.add(channel.id);failures.push(error);console.warn('Head/Senior Management channel access:',channel.id,error.code||error.message);}}));
    if(roleUpdateFailed)throw Error('Could not update Head/Senior Management role permissions; verify the bot has Manage Roles and is above both roles.');
    if(failures.length)throw Error(`${failures.length} channel permission updates remain pending`);
    return true;
  }
  async function flush(guild){if(flushing||!pending.size)return;flushing=true;try{const ids=[...pending];for(let offset=0;offset<ids.length;offset+=8)await Promise.all(ids.slice(offset,offset+8).map(async id=>{pending.delete(id);try{const channel=guild.channels.cache.get(id)||await guild.channels.fetch(id);await apply(channel);}catch(error){if(error.code!==10003)pending.add(id);console.warn('Head/Senior Management channel access:',id,error.code||error.message);}}));}finally{flushing=false;}}
  function install(){client.on('channelCreate',queue);client.on('channelUpdate',(_,channel)=>{queue(channel);for(const child of channel.children?.cache?.values?.()||[])queue(child);});client.on('roleUpdate',(_,role)=>{if(role.id===SOURCE&&role.guild.id===c.guildId)for(const channel of role.guild.channels.cache.values())queue(channel);});}
  return {install,reconcile,flush};
}
module.exports={createHeadManagementAccess,SOURCE,TARGETS};
