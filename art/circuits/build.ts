/** Rebuild every source circuit using the same samples as the game.
 * Run npx tsx art/circuits/build.ts from the project root.
 */
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Box3,Mesh,Vector3} from 'three'
import {Course} from '../../src/course'
import {templates} from '../../src/tracks'
import {badge} from '../../src/road'

const here=fileURLToPath(new URL('.',import.meta.url))
const fallback='C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
const blender=process.env.BLENDER|| (existsSync(fallback)?fallback:'blender')
const circuits=templates.map(track=>{
  const c=new Course(track)
  const grid=Array.from({length:10},(_,i)=>{
    const s=-6-i*6.5
    return {x:(i%2?-1:1)*c.at(s).width*.2,ticks:[.81,2.49,2.62].map(v=>c.at(s+v))}
  })
  return {
    id:track.name.toLowerCase().replaceAll(' ','-'),
    track,length:c.length,samples:c.samples,grid,
    finish:Array.from({length:4},(_,j)=>c.at(j*c.at(0).width/32))
  }
})
const logo=badge(5.8).geometry
const verts=Array.from(logo.attributes.position.array)
const input=join(here,'.course-samples.json')
try{
  writeFileSync(input,JSON.stringify({circuits,verts}))
  execFileSync(blender,['--background','--factory-startup','--python-exit-code','1',
    '--python',join(here,'make.py')],{stdio:'inherit'})
}finally{
  rmSync(input,{force:true})
}

for(const {id,track,samples} of circuits){
  const buf=readFileSync(join(here,id+'.glb'))
  const data=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength)
  const {scene}=await new GLTFLoader().parseAsync(data,'')
  let triangles=0,draws=0
  const deck=new Set<string>()
  const rail=new Set<string>()
  let inverted=0
  const key=(x:number,y:number,z:number)=>[x,y,z].map(Math.fround).join('/')
  scene.traverse(obj=>{
    if(!(obj instanceof Mesh))return
    const geo=obj.geometry,pos=geo.attributes.position
    assert.ok(geo.index && pos && geo.attributes.normal, obj.name)
    assert.ok(!obj.material.map && !obj.material.normalMap)
    triangles+=geo.index.count/3
    draws++
    for(let i=0;i<pos.count;i++){
      const {x,y,z}=new Vector3().fromBufferAttribute(pos,i)
      assert.ok(Number.isFinite(x+y+z))
      if(obj.material.name.startsWith('Asphalt')){
        deck.add(key(x,y,z))
        if(geo.attributes.normal.getY(i)<-.9)inverted++
      }
      if(obj.material.name.startsWith('Barrier')&&obj.material.name.includes('safety'))rail.add(key(x,y,z))
    }
  })
  assert.ok(triangles<90000&&draws<=26)
  if(track.points.some(p=>p.type==='loop'))assert.ok(inverted>10,'Loop must invert the driving surface')
  const bounds=new Box3().setFromObject(scene)
  for(const s of samples){
    assert.ok(bounds.containsPoint(new Vector3(s.x,s.y,s.z)))
    for(const f of [-1,1]){
      const w=f*(s.width*.5+1.6)
      assert.ok(deck.has(key(s.x-w*s.dz,s.y,s.z+w*s.dx)),
        'Deck edge must match the runtime spline for '+track.name+' at '+s.s)
      if(s.loop!==undefined){
        const lateral=f*(s.width*.5+1.31),along=-1.01*Math.sin(s.loop)
        assert.ok(rail.has(key(s.x-lateral*s.dz+along*s.dx,s.y+1.01*Math.cos(s.loop),s.z+lateral*s.dx+along*s.dz)),
          'Loop rail must follow local pitch at '+s.s)
      }
    }
  }
  console.log(track.name, samples.length,'samples verified,',triangles,'triangles,',draws,'draws,',Math.round(buf.length/1024),'KiB')
}
