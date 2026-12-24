// Offline automated validation. No production services, downloads, cameras or microphones
// are started by this runner; integration fixtures use local ephemeral ports.
import {existsSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const argv=process.argv.slice(2);
let jsOnly=false,check=false,sharedPython=null;
for(let i=0;i<argv.length;i++){
  if(argv[i]==='--js-only')jsOnly=true;
  else if(argv[i]==='--check')check=true;
  else if(argv[i]==='--python'&&argv[i+1]&&!argv[i+1].startsWith('--')) sharedPython=resolve(argv[++i]);
  else {console.error('Usage: node scripts/validate.mjs [--check] [--js-only] [--python /absolute/path]');process.exit(2);}
}
const suites=[];
for(const [name,folder] of [['Gateway, dashboard and LAN','geolocation-server'],['Desktop launcher and history','desktop']]){
  const cwd=join(root,folder),testDir=join(cwd,'tests');
  const files=existsSync(testDir)?readdirSync(testDir).filter(f=>f.endsWith('.test.js')).sort():[];
  const missing=[];
  if(!files.length)missing.push('No JavaScript test files in '+testDir);
  if(folder==='geolocation-server'){
    const req=createRequire(join(cwd,'package.json'));
    for(const dep of ['express','socket.io','socket.io-client']){
      try{req.resolve(dep);}catch{missing.push('Missing '+dep+'; run npm ci in '+folder);}
    }
  }
  suites.push({name,cwd,exe:process.execPath,args:['--test',...files.map(f=>join('tests',f))],missing});
}
if(!jsOnly){
  for(const [name,folder] of [['YOLO fatigue API','yolo-model-server'],['Voice intelligence','voice-command-server'],['Facial measurement API','driver-monitoring']]){
    const cwd=join(root,folder);
    const exe=sharedPython||join(cwd,'.venv',...(process.platform==='win32'?['Scripts','python.exe']:['bin','python']));
    const missing=[];
    if(!existsSync(exe))missing.push('Missing interpreter: '+exe+'; create/install the service environment first.');
    const testDir=join(cwd,'tests');
    if(!existsSync(testDir)||!readdirSync(testDir).some(f=>/^test_.*\.py$/.test(f)))missing.push('Missing Python tests in '+testDir);
    suites.push({name,cwd,exe,args:['-m','unittest','discover','-s','tests','-v'],missing});
  }
}
console.log('DriveSense | '+(check?'validation preflight':jsOnly?'JavaScript validation':'full automated validation'));
if(sharedPython)console.log('Explicit shared Python override: '+sharedPython);
const summary=[];
for(const suite of suites){
  console.log('\n=== '+suite.name+' ===');
  if(suite.missing.length){
    suite.missing.forEach(x=>console.error(x));
    summary.push([suite.name,'NOT RUN',0]);continue;
  }
  if(check){console.log('Test files and runner found.');summary.push([suite.name,'READY',0]);continue;}
  const start=performance.now();
  const result=spawnSync(suite.exe,suite.args,{cwd:suite.cwd,stdio:'inherit',shell:false,windowsHide:true,timeout:180000});
  if(result.error)console.error(result.error.message);
  const elapsed=((performance.now()-start)/1000).toFixed(2);
  summary.push([suite.name,result.status===0&&!result.error?'PASS':'FAIL',elapsed]);
}
console.log('\n=== Validation summary ===');
for(const [name,status,seconds] of summary)console.log(status.padEnd(9)+' '+name+(check?'':' ('+seconds+' s)'));
const failed=summary.some(([,status])=>!['PASS','READY'].includes(status));
console.log(check?'Preflight checks file presence only, not model or dependency readiness.':
  'Fixture-based automated tests only; target-device, real-model and GUI validation are separate.');
if(jsOnly)console.log('Python suites were explicitly excluded.');
process.exitCode=failed?1:0;
