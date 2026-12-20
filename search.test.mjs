import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults, match, routes} from './site/search.mjs'

const fixture={name:'W 58th Street',bk:false,beds:1,routes:[]}
const rate={start:'2027-06-01',min:1,price:3500}
function search(r={},offer={},filters={}){
  return match({...fixture,...r,rates:[{...rate,...offer}]},{...defaults,...filters},'2026-12-20')
}
test('Include both boundaries and use the correct cap',()=>{
  assert.ok(search())
  assert.ok(search({name:'West 110th St',beds:2},{price:4200,start:'2027-08-01'}))
  assert.ok(!search({name:'West 111th St'}))
  assert.ok(!search({},{price:3501}))
  assert.ok(!search({beds:2},{price:4201}))
  assert.ok(!search({},{start:'2027-08-02'}))
})
test('Require a direct subway and apply both time limits',()=>{
  const bk={bk:true,lat:40.7,lon:-73.9}
  const s={...bk,options:[{line:'A',ride:25}]}
  assert.ok(!search(bk))
  const r={...bk,routes:routes(bk,[s])}
  assert.ok(search(r))
  assert.ok(!search(r,{},{ride:24}))
  assert.ok(!search({...r,routes:[{walk:13,ride:10}]}))
})
test('Check lease duration and earlier availability',()=>{
  assert.ok(!search({},{end:'2027-06-30'}))
  assert.ok(search({},{end:'2027-07-01'}))
  assert.ok(!search({},{max:6},{months:12}))
  assert.equal(search({},{min:12,max:14}).rank,0)
  assert.ok(!search({},{start:'2027-05-30'}))
  assert.ok(search({},{start:'2027-05-30'},{earlier:true}))
})
