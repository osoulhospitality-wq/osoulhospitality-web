import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerData,periodTotals,riskCell,ratingTrends,assetHealth} from '../../pilot/workspaces/owners.js';
import {createDemo,scopeDemo} from '../../pilot/workspaces/data.js';

test('owner remains scoped to the selected building, preserving exact order and unit totals',()=>{
  const all=createDemo(),site=all.sites[0],m=ownerData(all,[site]);
  for(const table of ['assets','units','jobs','history','forecasts','decisions','risks','visits','utilities','employees','compliance']){
    assert(m[table].length);assert(m[table].every(x=>x.siteId===site.id));
  }
  assert.equal(m.available.length+m.offline.length,m.units.length);
  assert.equal(m.units.length,site.capacity);
  assert(m.overdue.every(j=>j.status!=='completed' && j.dueDate<all.asOf));
  assert(m.decisions[0].priority==='critical');
  assert.equal(riskCell(m.risks,'critical','overdue',all.asOf).length,1);
});

test('each monthly total requires all selected sites; missing or duplicate observations stay unknown',()=>{
  const db=createDemo(),scoped=scopeDemo(db,{clientId:'c1'}),sites=scoped.sites;
  const month=scoped.history[0].period;
  const rows=scoped.history.filter(h=>h.period===month);
  const totals=values=>periodTotals(values,sites,['revenue','soldNights']);
  assert.equal(totals(rows)[0].revenue,rows.reduce((a,r)=>a+r.revenue,0));
  assert.equal(totals(rows.slice(1))[0].revenue,null);
  assert.equal(totals([...rows,rows[0]])[0].revenue,null);
  assert.equal(totals(rows.map(r=>({...r,revenue:0})))[0].revenue,0);
});

test('invalid dates and closed risks do not show as overdue',()=>{
  const db=createDemo(),site=db.sites[0],base=db.risks[0];
  const risks=[{...base,status:'closed'},{...base,id:'undated',dueDate:''}];
  const m=ownerData({...db,risks,jobs:[{...db.jobs[0],status:'open',dueDate:''}]},[site]);
  assert.equal(m.overdue.length,0);
  assert.deepEqual(riskCell(m.risks,'critical','undated',db.asOf).map(r=>r.id),['undated']);
  assert.equal(riskCell(m.risks,'critical','overdue',db.asOf).length,0);
});

test('asset availability requires full known coverage; empty or unknown status is unverified',()=>{
  assert.equal(assetHealth([{status:'available'},{status:'attention'}]).index,50);
  assert.equal(assetHealth([{status:'available'},{status:'unmeasured'}]).index,null);
  assert.equal(assetHealth([]).index,null);
});
test('rating trends keep platform and scale distinct, exclude invalid or future rows, and compare equal windows',()=>{
  const r=(platform,maxScore,score,date)=>({platform,maxScore,score,date});
  const rows=[r('G',5,4,'2026-11-28'),r('G',5,2,'2026-11-01'),r('G',5,1,'2026-10-31'),
    r('G',10,9,'2026-11-24'),r('B',10,8,'2026-11-22'),r('G',5,6,'2026-11-28'),r('G',5,5,'2026-11-29')];
  const groups=ratingTrends(rows,'2026-11-28');
  assert.equal(groups.length,3);
  const g=groups.find(g=>g.platform==='G'&&g.scale===5);
  assert.equal(g.current.length,2);assert.equal(g.currentMean,3);assert.equal(g.priorMean,1);
  assert.equal(groups.find(g=>g.platform==='B').priorMean,null);
});
