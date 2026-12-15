const test=require('node:test');
const assert=require('node:assert/strict');
const c=require('../config.json');
const access=require('../src/access');
const member=ids=>({roles:{cache:new Map(ids.map(id=>[id,{id}]))}});

test('devlog permits owners and developers with the configured roles',()=>{
  for(const id of [...c.ownership,'1566156709280489562','1575717309044236358']) {
    assert.equal(access.has(member([id]),c.developerLog.roleIds),true,id);
  }
  assert.equal(access.has(member([]),c.developerLog.roleIds),false);
  assert.equal(access.has(member(['1566156659204563014']),c.developerLog.roleIds),false);
});
