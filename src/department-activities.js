const {ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,MessageFlags}=require('discord.js');
const c=require('../config.json'),access=require('./access');

const departments={metcommand:{name:'Metropolitan Police (MET)',label:'MET'},las:{name:'London Ambulance Service (LAS)',label:'LAS'},lfb:{name:'London Fire Brigade (LFB)',label:'LFB'},highwayscommand:{name:'National Highways',label:'Highways'},civiliancommand:{name:'Civilian',label:'Civilian'}};
const parseStart=value=>{if(!/(Z|[+-]\d{2}:\d{2})$/i.test(value))throw Error('Use an ISO date and time with a timezone, for example 2026-12-20T19:30:00Z.');const ms=Date.parse(value);if(!Number.isFinite(ms)||ms<Date.now()+5*60000||ms>Date.now()+365*86400000)throw Error('Choose a valid start time between five minutes and one year from now.');return ms;};
function createDepartmentActivities({db}){
 let ticking=false;
 const state=()=>db.getGuildConfig(c.guildId);
 const all=()=>state().departmentActivities||{};
 const save=(id,event)=>db.editGuildConfig(c.guildId,g=>({...g,departmentActivities:{...(g.departmentActivities||{}),[id]:event}}));
 const channelId=()=>state().communityChannelIds?.departmentActivities;
 const canRun=(member,department)=>access.has(member,c.management)||access.has(member,access.routeRoles(department));
 const canRunAny=member=>access.has(member,c.management)||Object.keys(departments).some(route=>access.has(member,access.routeRoles(route)));
 function embed(event){const start=Math.floor(event.startsAt/1000),attendees=event.attendees||[];return new EmbedBuilder().setColor(event.status==='cancelled'?0x747f8d:0x3498db).setTitle(`${event.departmentLabel} • ${event.title}`.slice(0,256)).setDescription(event.status==='cancelled'?'This activity has been cancelled.':event.details).addFields({name:'Starts',value:`<t:${start}:F>\n<t:${start}:R>`,inline:true},{name:'Department',value:event.departmentName,inline:true},{name:`Attendance (${attendees.length})`,value:attendees.length?attendees.slice(0,20).map(id=>`<@${id}>`).join('\n')+(attendees.length>20?`\n…and ${attendees.length-20} more`:'' ):'No one has signed up yet.'}).setFooter({text:`Activity ID: ${event.id}`}).setTimestamp(new Date(event.createdAt));}
 const row=event=>event.status==='cancelled'?[]:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`activity:attend:${event.id}`).setLabel('Attend / withdraw').setStyle(ButtonStyle.Success))];
 async function publish(guild,event){const id=channelId();if(!id)throw Error('The Department Activities channel is still being set up.');const channel=await guild.channels.fetch(id);let message=event.messageId?await channel.messages.fetch(event.messageId).catch(e=>e.code===10008?null:Promise.reject(e)):null;if(message)await message.edit({embeds:[embed(event)],components:row(event),allowedMentions:{parse:[]}});else if(event.status!=='cancelled'){message=await channel.send({embeds:[embed(event)],components:row(event),allowedMentions:{parse:[]}});event={...event,messageId:message.id};await save(event.id,event);}return event;}
 async function handleCommand(i,member){const sub=i.options.getSubcommand();
  if(sub==='schedule'){
   const route=i.options.getString('department',true);if(!departments[route])throw Error('Choose a supported department.');if(!canRun(member,route))throw Error(`Only ${departments[route].label} Command or Management+ can schedule ${departments[route].label} activities.`);
   const startsAt=parseStart(i.options.getString('starts_at',true)),title=i.options.getString('title',true).trim(),details=i.options.getString('details',true).trim();if(!title||!details)throw Error('Add a title and event details.');let event={id:'A'+Date.now().toString(36).toUpperCase()+Math.random().toString(36).slice(2,5).toUpperCase(),department:route,departmentName:departments[route].name,departmentLabel:departments[route].label,title,details,startsAt,createdAt:Date.now(),createdBy:i.user.id,attendees:[],remindersSent:[],status:'scheduled'};
   await i.deferReply({flags:MessageFlags.Ephemeral});await save(event.id,event);try{event=await publish(i.guild,event);}catch(error){console.warn('Activity publish will retry:',error.code||error.message);}return i.editReply(`Activity scheduled for <t:${Math.floor(startsAt/1000)}:F>.${event.messageId?'': ' It is saved and will appear in #department-activities when the channel is available.'}`);
  }
  if(sub==='list'){
   if(!canRunAny(member))throw Error('Department Command or Management+ required.');const active=Object.values(all()).filter(e=>e.status==='scheduled').sort((a,b)=>a.startsAt-b.startsAt).slice(0,20);return i.reply({content:active.length?active.map(e=>`**${e.departmentLabel} — ${e.title}** • <t:${Math.floor(e.startsAt/1000)}:F> • ${e.attendees.length} attending • ID: ${e.id}`).join('\n'):'No upcoming activities are scheduled.',flags:MessageFlags.Ephemeral});
  }
  if(sub==='cancel'){
   const id=i.options.getString('event_id',true).toUpperCase(),event=all()[id];if(!event||event.status!=='scheduled')throw Error('That upcoming activity could not be found.');if(!canRun(member,event.department))throw Error(`Only ${event.departmentLabel} Command or Management+ can cancel this activity.`);await i.deferReply({flags:MessageFlags.Ephemeral});const cancelled={...event,status:'cancelled',cancelledAt:Date.now(),cancelledBy:i.user.id};await save(id,cancelled);try{await publish(i.guild,cancelled);}catch(error){console.warn('Activity cancellation display will retry:',error.code||error.message);}return i.editReply(`**${event.title}** has been cancelled.`);
  }
  throw Error('Unknown department activity action.');
 }
 async function handleButton(i){const id=i.customId.split(':')[2],event=all()[id];if(!event||event.status!=='scheduled')throw Error('This activity is no longer open for attendance.');if(event.startsAt<Date.now()-5*60000)throw Error('Attendance has closed for this activity.');await i.deferReply({flags:MessageFlags.Ephemeral});const attendees=new Set(event.attendees||[]);const withdrawing=attendees.has(i.user.id);if(withdrawing)attendees.delete(i.user.id);else attendees.add(i.user.id);const next={...event,attendees:[...attendees]};await save(id,next);try{await publish(i.guild,next);}catch(error){console.warn('Activity attendance display will retry:',error.code||error.message);}return i.editReply(withdrawing?'You have been removed from the attendance list.':'You are on the attendance list.');}
 async function tick(guild){if(ticking)return;ticking=true;try{const channel=channelId()?await guild.channels.fetch(channelId()).catch(()=>null):null;for(const event of Object.values(all())){
   if(event.status==='cancelled'&&!event.cancelledMessageSynced){const cancelled={...event};try{await publish(guild,cancelled);await save(event.id,{...cancelled,cancelledMessageSynced:true});}catch(error){console.warn('Activity cancellation retry:',error.code||error.message);}continue;}
   if(event.status!=='scheduled')continue;
   if(!event.messageId){try{await publish(guild,event);}catch(error){console.warn('Activity publish retry:',error.code||error.message);}}
   let remindersSent=[...(event.remindersSent||[])];for(const [key,lead,label]of [['30m',30*60000,'in 30 minutes'],['start',0,'is starting now']]){if(remindersSent.includes(key))continue;const now=Date.now(),due=key==='30m'?now>=event.startsAt-lead&&now<event.startsAt:now>=event.startsAt;if(!due)continue;const late=key==='30m'?false:now>event.startsAt+5*60000;const attendees=event.attendees||[];if(!late&&attendees.length&&channel){const ids=attendees.slice(0,100);const mention=ids.map(id=>`<@${id}>`).join(' ');await channel.send({content:`${mention}\n**${event.departmentLabel} activity ${label}: ${event.title}**`,allowedMentions:{parse:[],users:ids}}).catch(error=>console.warn('Activity reminder:',error.code||error.message));}remindersSent.push(key);await save(event.id,{...event,remindersSent});}
  }
 }finally{ticking=false;}}
 return {handleCommand,handleButton,tick,canRun};
}
module.exports={createDepartmentActivities,departments,parseStart};
