import fs from 'node:fs';

const tap = fs.readFileSync(process.argv[2], 'utf8');
const contador = nome => Number(tap.match(new RegExp(`^(?:# |ℹ )${nome} (\\d+)\\s*$`, 'm'))?.[1] ?? NaN);
if (!(contador('tests') > 0) || contador('pass') !== contador('tests') ||
    ['fail', 'skipped', 'cancelled', 'todo'].some(nome => contador(nome) !== 0)) {
  console.error('A suíte deve terminar sem falhas, cancelamentos, TODO ou testes ignorados.');
  process.exitCode = 1;
} else {
  console.log(`Validados ${contador('tests')} testes, sem testes ignorados.`);
}
