import test from 'node:test';
import assert from 'node:assert/strict';
import { usable, readVerified, summarizeConnections } from '../../ui/connection-state.js';

const account = { id:'a'.repeat(32), name:'Production' };
const verified = { connected:true, factoryCompatible:true, status:'connected', authMethod:'oauth', secureStorage:true,
  identity:'operator@example.com', accounts:[account], selectedAccount:account.id,
  permissions:{ workersRead:{ status:'passed' } } };

test('connection usability requires live compatible auth and secure OAuth storage', () => {
  assert.equal(usable(verified),true);
  assert.equal(usable({...verified,secureStorage:false}),false);
  assert.equal(usable({...verified,status:'authentication-expired'}),false);
  assert.equal(usable({...verified,factoryCompatible:false}),false);
  assert.equal(usable({...verified,authMethod:'api_token',secureStorage:false}),true);
});

test('Workers read verification is scoped to the selected account', () => {
  assert.equal(readVerified(verified,account.id),true);
  assert.equal(readVerified(verified,'b'.repeat(32)),false);
  assert.equal(readVerified({...verified,permissions:{workersRead:{status:'failed'}}},account.id),false);
});

test('connection summary aggregates accounts only from usable Wrangler profiles', () => {
  const profiles=[{authProfile:'team-a',available:true},{authProfile:'team-b',available:true},{authProfile:'missing',available:false}];
  const cache=new Map([['team-a',verified],['team-b',{...verified,identity:'second@example.com',accounts:[{id:'b'.repeat(32),name:'Development'}]}],['missing',verified]]);
  const result=summarizeConnections(profiles,cache);
  assert.equal(result.authenticated,2);
  assert.equal(result.accounts.length,2);
  assert.deepEqual(result.identities.sort(),['operator@example.com','second@example.com']);
});
