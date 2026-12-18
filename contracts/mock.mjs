// Local UI fixture server, intentionally read-only. No AWS or decision logic.
// Node 18+ with no dependencies. Use only fake data. Do not deploy this file.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

export const base = '/v1/schools/sanskriti';
export const load = path => JSON.parse(readFileSync(new URL('./'+path+'.json',import.meta.url),'utf8'));
export const modes = ['before','after','late','test'];
export function mock(mode='after'){
  if (!modes.includes(mode)) throw Error('Choose before, after, late or test.');
  const cases = mode==='test' ? ['test-yes','test-no','test-unknown'] : [mode];
  const pairs=cases.map(c=>({input:load('requests/'+(mode==='test'?c:'family')),output:load('responses/'+c)}));
  const evidence=load('evidence');
  const ids=new Set((mode==='test'?['S14']:mode==='before'?['S18']:['S18','S20'])
    .flatMap(doc=>load('notices/'+doc).clauses.map(c=>c.id)));
  return createServer(async (req,res)=>{
    const send=(status,body)=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',
        'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':'Content-Type','X-Demo-Mode':'fixture-'+mode});
      res.end(status===204?'':JSON.stringify(body));
    };
    if (req.method==='OPTIONS')return send(204);
    if (req.method==='POST' && req.url===base+'/plans/resolve'){
      let value;
      try{
        let text='';
        req.setEncoding('utf8');
        for await (const part of req){text+=part;if(text.length>16384)return send(413,{error:'TOO_LARGE'});}
        value=JSON.parse(text);
      }catch{return send(400,{error:'BAD_JSON'})}
      const match=pairs.find(p=>isDeepStrictEqual(p.input,value));
      return match ? send(200,match.output) : send(422,{error:'NO_FIXTURE',mode,cases});
    }
    if(req.method==='GET'&&req.url.startsWith(base+'/revisions/')){
      const p=req.url.slice(base.length+1).split('/');
      if(p.length===4 && p[0]==='revisions' && p[1]===String(pairs[0].output.revision)
        && p[2]==='evidence' && ids.has(p[3]))return send(200,evidence[p[3]]);
    }
    return send(404,{error:'READ_ONLY_MOCK'});
  });
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const mode=process.argv[2]??'after';
  const port=Number(process.env.PORT || 4174);
  mock(mode).listen(port,'127.0.0.1',()=>console.log('Fixture mode '+mode+' | http://127.0.0.1:'+port+base));
}
