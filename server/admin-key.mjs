import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { privateRoot } from './community/database.mjs';
import { key, digest } from './community/common.mjs';
import { settings } from './storage.mjs';

const env=settings();
const target=join(privateRoot(env),'administrator.hash');
if (env.JOEY_ADMIN_HASH) throw Error('已经设置 JOEY_ADMIN_HASH。使用文件密钥前请移除该环境变量。');
if (existsSync(target) && !process.argv.includes('--rotate')) throw Error('已配置管理员密钥。确实需要轮换时加 -- --rotate。');
const secret='jq_host_'+key();
writeFileSync(target+'.new',digest(secret)+'\n',{flag:'wx',mode:0o600});
renameSync(target+'.new',target);
console.log('请将下列密钥保存在密码管理器。只显示这一次，供 /desk/ 登录使用。');
console.log(secret);
