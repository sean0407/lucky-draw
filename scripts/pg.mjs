// 本機用的 Postgres：資料放在指定資料夾，只聽 127.0.0.1。
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const env = { ...process.env, LC_ALL: 'C' }; // macOS 上沒設 locale 時 Postgres 會拒絕啟動

export function startPg(dir, port) {
  const data = path.resolve(dir);
  if (!existsSync(path.join(data, 'PG_VERSION'))) {
    mkdirSync(path.dirname(data), { recursive: true });
    execFileSync('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C'], { stdio: 'ignore' });
  }
  const running = () => { try { execFileSync('pg_ctl', ['-D', data, 'status'], { stdio: 'ignore' }); return true; } catch { return false; } };
  if (!running()) execFileSync('pg_ctl', ['-D', data, '-w', '-l', data + '.log', '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`, 'start'], { stdio: 'ignore', env });
  return {
    url: `postgres://postgres@127.0.0.1:${port}/postgres`,
    stop: () => { try { execFileSync('pg_ctl', ['-D', data, '-m', 'fast', 'stop'], { stdio: 'ignore' }); } catch {} },
  };
}
