import http from 'node:http';import {readFile} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
const root=new URL('./',import.meta.url),port=Number(process.env.PORT||8787);
const files={'/':'index.html','/index.html':'index.html','/app.mjs':'app.mjs','/core.mjs':'core.mjs','/style.css':'style.css','/company.json':'company.json','/demo.json':'demo.json','/snapshot.json':'snapshot.json'};
const types={html:'text/html; charset=utf-8',mjs:'text/javascript; charset=utf-8',json:'application/json; charset=utf-8',css:'text/css; charset=utf-8'};
http.createServer(async(req,res)=>{
 if(req.method!=='GET'){res.writeHead(405);return res.end();}
 const file=files[new URL(req.url,'http://localhost').pathname];if(!file){res.writeHead(404);return res.end('Not found');}
 try{const data=await readFile(new URL(file,root));res.writeHead(200,{'Content-Type':types[file.split('.').pop()],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"});res.end(data);}catch{res.writeHead(404);res.end('快照未接入；请运行同步或导入符合契约的 snapshot.json');}
}).listen(port,'127.0.0.1',()=>console.log(`SEO dashboard: http://127.0.0.1:${port}（仅本机预览；生产部署必须前置身份认证与权限白名单，禁止公网无鉴权暴露）`));
