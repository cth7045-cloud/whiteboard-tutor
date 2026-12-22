// 화면 흉내 시험을 나눠서 동시에 모두 돌린다: node run.cjs (1분 안쪽)
const { spawn } = require('child_process'), path = require('path'), os = require('os');
const parts = os.cpus().length >= 4 ? 2 : 1;
const jobs = ['bigboard.cjs', 'lessons.cjs'].flatMap(f => Array.from({ length: parts }, (_, i) => [f, `${i}/${parts}`]));
Promise.all(jobs.map(([f, part]) => new Promise(done => {
  let out = ''; const p = spawn(process.execPath, [path.join(__dirname, f)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PART: part } });
  p.stdout.setEncoding('utf8').on('data', d => out += d); p.stderr.setEncoding('utf8').on('data', d => out += d);
  p.on('close', code => { console.log(`\n== ${f} ${part}\n${out.trimEnd()}`); done(code); });
}))).then(codes => { const bad = codes.filter(Boolean).length; console.log(bad ? `\n실패한 묶음 ${bad}개` : '\n화면 흉내 시험 모두 통과'); process.exit(bad ? 1 : 0); });
