const test=require('node:test'),assert=require('node:assert/strict');
const {PermissionFlagsBits:P}=require('discord.js');
const {desiredOverwrite,roleId,hiddenId,createCoOwnerAccess}=require('../src/coowner-access');
const c=require('../config.json');
function channel(id='normal',name='general'){return {id,name,guild:{id:c.guildId},permissionOverwrites:{cache:new Map([[roleId,{allow:{bitfield:P.MentionEveryone},deny:{bitfield:P.SendMessages}}]])}};}
test('mirrors role channel permissions without administrator or guild privileges',()=>{const ch=channel(),role={permissions:{bitfield:P.ViewChannel|P.SendMessages|P.Administrator|P.BanMembers}};const desired=desiredOverwrite(ch,role);assert.equal(desired.allow,P.ViewChannel|P.SendMessages);assert.equal(desired.deny,0n);assert.equal(ch.permissionOverwrites.cache.get(roleId).allow.bitfield,P.MentionEveryone);});
test('hidden channel stays excluded by ID after rename and by name on recreation',()=>{for(const ch of [channel(hiddenId,'renamed'),channel('new','hidden-vc')]){const desired=desiredOverwrite(ch,{permissions:{bitfield:P.ViewChannel|P.Connect}});assert.equal(desired.allow&(P.ViewChannel|P.Connect),0n);assert.equal(desired.deny&(P.ViewChannel|P.Connect),P.ViewChannel|P.Connect);}});
test('reconciliation updates only co-owner, retries failures and stops rewriting correct overwrites',async()=>{
 const ch=channel();let writes=0,fail=true;
 const guild={id:c.guildId,roles:{fetch:async()=>({permissions:{bitfield:P.ViewChannel|P.SendMessages}})},channels:{fetch:async id=>id?ch:new Map([[ch.id,ch]])}};
 const bot=createCoOwnerAccess({client:{rest:{put:async(route,{body})=>{writes++;assert.ok(route.endsWith('/'+roleId));if(fail)throw Error('temporary');ch.permissionOverwrites.cache.set(roleId,{allow:{bitfield:BigInt(body.allow)},deny:{bitfield:BigInt(body.deny)}});}}}});
 await bot.reconcile(guild);assert.equal(writes,1);fail=false;await bot.flush(guild);assert.equal(writes,2);await bot.reconcile(guild);assert.equal(writes,2);
});
