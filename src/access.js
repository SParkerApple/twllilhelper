const c=require('../config.json');
const has=(member,ids)=>ids.some(id=>member?.roles?.cache?.has(id));
const isFullAccess=m=>has(m,c.management);
const staffLevel=m=>has(m,c.management)?100:has(m,['1566156669463822377'])?3:has(m,c.support)?1:0;
const policy=()=>({staffRoleLevels:Object.fromEntries([...c.management.map(id=>[id,100]),...c.support.map(id=>[id,id==='1566156669463822377'?3:1])])});
const bypass=m=>has(m,[...c.ownership,...c.developers]);
function staffTicketRoles(){return [...new Set([...c.support,...c.management,...c.ownership,...c.developers,...Object.entries(c.ticketDepartments||{}).filter(([route])=>route!=='safeguarding').flatMap(([,d])=>d.roleIds||[])])];}
function routeRoles(route){if(c.ticketDepartments?.[route])return ['safeguarding','civiliancommand'].includes(route)?[...c.ticketDepartments[route].roleIds]:[...new Set([...staffTicketRoles(),...c.ticketDepartments[route].roleIds])];return route==='support'?staffTicketRoles():route==='management'?[...c.management,...c.ownership,...c.developers]:route==='ownership'?[...c.ownership,...c.developers]:[...c.developers,...c.ownership];}
const canWorkTicket=(m,t)=>has(m,routeRoles(t.route));
const canManageTicket=m=>has(m,[...staffTicketRoles(),...(c.ticketDepartments?.safeguarding?.roleIds||[])]);
function canTransfer(m,from,to){const routeExists=Object.hasOwn(c.categories,to)||Object.hasOwn(c.ticketDepartments||{},to);if(!routeExists||from===to||from==='safeguarding'||to==='safeguarding')return false;return has(m,staffTicketRoles());}
function canAnnounce(m,name){return Boolean(c.announcements[name]&&has(m,c.announcements[name].roles));}
module.exports={has,isFullAccess,staffLevel,policy,bypass,routeRoles,canWorkTicket,canManageTicket,canTransfer,canAnnounce,staffTicketRoles};
