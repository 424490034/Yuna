const h={'Accept':'*/*','Sec-Fetch-Dest':'script','Sec-Fetch-Mode':'cors','Sec-Fetch-Site':'same-origin','Origin':'http://127.0.0.1:3000','Referer':'http://127.0.0.1:3000/index.html'};
const r=await fetch('http://127.0.0.1:3000/src/renderer/App.tsx',{headers:h});
const t=await r.text();
console.log('status',r.status,'ct',r.headers.get('content-type'),'len',t.length);
console.log(t.slice(0,1200));
