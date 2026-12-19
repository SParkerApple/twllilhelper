const {SlashCommandBuilder:S,InteractionContextType,PermissionFlagsBits}=require('discord.js');
const c=require('../config.json');
const {commands}=require('./base-commands');
const text=(s,n,d,required=true,max=1000)=>s.addStringOption(o=>o.setName(n).setDescription(d).setRequired(required).setMaxLength(max));
for(const [name,a]of Object.entries(c.announcements)){const cmd=new S().setName(name).setDescription('Post to '+a.label+'.');text(cmd,'message','Announcement text',true,4000);text(cmd,'title','Optional heading',false,256);commands.push(cmd);}
commands.push(text(text(new S().setName('devlog').setDescription('Post a development update to the developer logs channel.'),'message','Development update',true,4000),'title','Optional heading',false,256));
commands.push(new S().setName('exportroles').setDescription('Privately download every server role name and ID.').setDefaultMemberPermissions(PermissionFlagsBits.Administrator));
commands.push(new S().setName('manualverify').setDescription('Verify a member manually (Ownership only).')
  .addUserOption(o=>o.setName('user').setDescription('Member to verify').setRequired(true)));
commands.push(new S().setName('investigate').setDescription('Place a member under investigation and restrict their server roles.')
  .addUserOption(o=>o.setName('user').setDescription('Member to investigate').setRequired(true))
  .addStringOption(o=>o.setName('reason').setDescription('Reason for the investigation').setRequired(true).setMaxLength(1000)));
commands.push(new S().setName('uninvestigate').setDescription('Restore a saved role snapshot and clear investigation status.')
  .addUserOption(o=>o.setName('user').setDescription('Member to restore').setRequired(true)));
commands.push(new S().setName('archiveinvestigation').setDescription('Save roles for a member already placed under investigation.')
  .addUserOption(o=>o.setName('user').setDescription('Member to create a recovery archive for').setRequired(true))
  .addStringOption(o=>o.setName('roles').setDescription('Role IDs, role mentions, or exact names; one per line or comma-separated').setRequired(true).setMaxLength(4000))
  .addStringOption(o=>o.setName('nickname').setDescription('Nickname before investigation; leave empty if none').setRequired(false).setMaxLength(32)));
commands.push(new S().setName('departmentrole').setDescription('Assign or remove an authorised department or unit role.')
  .addStringOption(o=>o.setName('action').setDescription('Assign or remove the role').setRequired(true).addChoices({name:'Add role',value:'add'},{name:'Remove role',value:'remove'}))
  .addUserOption(o=>o.setName('member').setDescription('Member whose role will change').setRequired(true))
  .addRoleOption(o=>o.setName('role').setDescription('Role to assign or remove').setRequired(true)));
commands.push(new S().setName('suggestion').setDescription('Suggest an improvement for The Western Line.'));
commands.push(new S().setName('bugreport').setDescription('Report an in-game bug to the Developers.'));
function caseLogCommand(name,description){const cmd=new S().setName(name).setDescription(description);cmd.addUserOption(o=>o.setName('member').setDescription('Select or mention the member being moderated (their Discord ID is automatic)').setRequired(true));cmd.addStringOption(o=>o.setName('reason').setDescription('Reason for the recorded action').setRequired(true).setMaxLength(1000));cmd.addStringOption(o=>o.setName('action_taken').setDescription('Action taken').setRequired(true).setMaxLength(500));for(let n=1;n<=3;n++)cmd.addAttachmentOption(o=>o.setName('evidence'+(n===1?'':'_'+n)).setDescription('Optional image, clip or other evidence upload '+n).setRequired(false));cmd.addStringOption(o=>o.setName('evidence_links').setDescription('Optional evidence links (images, clips or other URLs)').setRequired(false).setMaxLength(1000));return cmd;}
commands.push(caseLogCommand('caselogmoderation','Log a numbered moderation case and notify the member.'));
commands.push(caseLogCommand('caselogmanagement','Log a numbered management case and notify the member.'));
const types=[{name:'General / in-game support',value:'support'},{name:'Player report',value:'report'},{name:'Punishment appeal',value:'appeal'},{name:'Developer / technical help',value:'developer'},{name:'LAS Department Ticket',value:'las'},{name:'LFB Department Ticket',value:'lfb'},{name:'MET Command Ticket',value:'metcommand'},{name:'Highways Command Ticket',value:'highwayscommand'},{name:'Civilian Command Ticket',value:'civiliancommand'},{name:'Safeguarding Ticket',value:'safeguarding'}];
const activity=new S().setName('departmentactivity').setDescription('Schedule and track department patrols and events.');
activity.addSubcommand(s=>s.setName('schedule').setDescription('Schedule a department activity.').addStringOption(o=>o.setName('department').setDescription('Department holding the activity').setRequired(true).addChoices({name:'MET',value:'metcommand'},{name:'LAS',value:'las'},{name:'LFB',value:'lfb'},{name:'Highways',value:'highwayscommand'},{name:'Civilian',value:'civiliancommand'})).addStringOption(o=>o.setName('title').setDescription('Patrol or event name').setRequired(true).setMaxLength(100)).addStringOption(o=>o.setName('starts_at').setDescription('ISO date/time with timezone, e.g. 2026-12-20T19:30:00Z').setRequired(true).setMaxLength(40)).addStringOption(o=>o.setName('details').setDescription('Meeting point and any useful instructions').setRequired(true).setMaxLength(1000)));
activity.addSubcommand(s=>s.setName('list').setDescription('View upcoming department activities.'));
activity.addSubcommand(s=>s.setName('cancel').setDescription('Cancel a scheduled activity.').addStringOption(o=>o.setName('event_id').setDescription('Activity ID shown on its post').setRequired(true).setMaxLength(20)));
commands.push(activity);
const massPatrol=new S().setName('masspatrol').setDescription('Post one patrol event for all departments with RSVP buttons.');
massPatrol.addSubcommand(s=>{
 s.setName('schedule').setDescription('Announce a cross-department mass patrol.')
  .addStringOption(o=>o.setName('date').setDescription('UK local date: YYYY-MM-DD, e.g. 2026-12-20').setRequired(true).setMaxLength(10))
  .addStringOption(o=>o.setName('time').setDescription('UK local 24-hour time: HH:MM, e.g. 18:30').setRequired(true).setMaxLength(5))
  .addStringOption(o=>o.setName('details').setDescription('Optional meeting place or instructions').setRequired(false).setMaxLength(1000));
 const capacities=[['met_bronze_slots','MET Bronze Command'],['met_silver_slots','MET Silver Command'],['met_gold_slots','MET Gold Command'],['las_command_slots','LAS Command'],['lfb_command_slots','LFB Command'],['highways_command_slots','Highways Command'],['civilian_command_slots','Civilian Command']];
 for(const [name,label]of capacities)s.addIntegerOption(o=>o.setName(name).setDescription(`Command attendance places for ${label} (0 disables the button)`).setRequired(false).setMinValue(0).setMaxValue(25));
 return s;
});
massPatrol.addSubcommand(s=>s.setName('list').setDescription('List upcoming mass patrols.'));
massPatrol.addSubcommand(s=>s.setName('cancel').setDescription('Cancel a scheduled mass patrol.').addStringOption(o=>o.setName('event_id').setDescription('Mass patrol ID from the schedule confirmation').setRequired(true).setMaxLength(20)));
commands.push(massPatrol);
const ticket=new S().setName('ticket').setDescription('FiveM support tickets.');
ticket.addSubcommand(s=>s.setName('open').setDescription('Open a private ticket.').addStringOption(o=>o.setName('type').setDescription('What do you need help with?').setRequired(true).addChoices(...types)));
ticket.addSubcommand(s=>s.setName('panel').setDescription('Publish or refresh the support panel.'));
ticket.addSubcommand(s=>text(s.setName('transfer').setDescription('Transfer this ticket along the Chain of Command.').addStringOption(o=>o.setName('destination').setDescription('Destination team').setRequired(true).addChoices(...[...Object.keys(c.categories),...Object.keys(c.ticketDepartments||{})].map(x=>({name:({las:'LAS Command',lfb:'LFB Command',metcommand:'MET Command'}[x]||c.ticketDepartments?.[x]?.name||({support:'Support',management:'Management',ownership:'Ownership',developer:'Developer'}[x])||x),value:x})))),'reason','Why the ticket is being transferred'));
for(const action of ['claim','transcript','reopen'])ticket.addSubcommand(s=>s.setName(action).setDescription(action+' this ticket.'));
ticket.addSubcommand(s=>text(s.setName('close').setDescription('Save a transcript and close this ticket.'),'reason','Resolution or reason'));
for(const action of ['add','remove'])ticket.addSubcommand(s=>text(s.setName(action).setDescription(action+' a participant.').addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true)),'reason','Reason'));
commands.push(ticket,new S().setName('verify').setDescription('Publish or refresh the verification panel.'),new S().setName('status').setDescription('Show bot connection and uptime.'),new S().setName('safeguard').setDescription('Review observable account risk indicators.').addSubcommand(s=>s.setName('scan').setDescription('Scan current members for recent accounts.')));
commands.push(text(new S().setName('say').setDescription('Send a staff message without mentions.'),'message','Message',true,2000));
module.exports={commands:commands.map(x=>x.setContexts(InteractionContextType.Guild)),types};
