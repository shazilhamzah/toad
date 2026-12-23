// ssh ProxyCommand: removes Android's stray trace text ("B|<pid>|dlclose" ... "E|") from what the phone sends.
// It sits between encrypted packets. SSH still checks the host key and every packet, so a wrong cut only ends the connection.
const p=require('net').connect(+process.argv[3],process.argv[2]);let buf='',open=0,timer,cut=0;
const FULL=/^B\|\d{1,7}\|dl(?:close|open)/;
function pump(force){let out='',i=0;while(i<buf.length){
  if(buf[i]==='B'){const rest=buf.slice(i,i+24),m=rest.match(FULL);if(m){open++;cut++;i+=m[0].length;continue}
    if(!force&&rest.length<24&&/^B(\|(\d{0,7}(\|(d(l(o(p(en?)?)?|c(l(o(se?)?)?)?)?)?)?)?)?)?$/.test(rest))break}
  if(open&&buf[i]==='E'){if(buf[i+1]==='|'){open--;i+=2;continue}if(!force&&i+1===buf.length)break}
  out+=buf[i++]}
 buf=buf.slice(i);if(out)process.stdout.write(Buffer.from(out,'latin1'));clearTimeout(timer);if(buf&&!force)timer=setTimeout(()=>pump(true),150)}
p.setNoDelay(true);p.on('data',d=>{buf+=d.toString('latin1');pump()});process.stdin.on('data',d=>p.write(d));process.stdin.on('end',()=>p.end());
p.on('close',()=>{pump(true);if(process.env.SSHF)console.error('trace lines removed',cut);process.exit()});p.on('error',e=>{console.error(e.message);process.exit(1)});
