(() => {
 const config=window.GALLERY_CLOUD;
 if(!config?.publishableKey || (['localhost','127.0.0.1'].includes(location.hostname)&&!new URLSearchParams(location.search).has('cloud')))return;
 const admin=location.pathname.endsWith('admin.html');
 const client=supabase.createClient(config.url,config.publishableKey,{auth:{storageKey:admin?'gallery-cloud-admin':'gallery-cloud-visitor'}});
 const images=new Map();let joining, signing, signAgainAfter=0;
 function unwrap(result){if(result.error)throw result.error;return result.data}
 async function ready(){const {session}=unwrap(await client.auth.getSession());if(session)return session;if(admin)throw Error('Войдите по почте');if(!joining)joining=client.auth.signInAnonymously().then(unwrap).finally(()=>joining=null);return (await joining).session}

 async function signImages(paths){
  while(signing)await signing;
  if(Date.now()<signAgainAfter)return;
  const needed=[...new Set(paths)].filter(path=>!(images.get(path)?.renewAfter>Date.now()));
  if(!needed.length)return;
  const started=Date.now();
  const batch=client.storage.from('gallery').createSignedUrls(needed,300).then(unwrap).then(entries=>{
   for(const entry of entries){
    if(!entry.error&&entry.signedUrl)images.set(entry.path,{url:entry.signedUrl,renewAfter:started+240000,expires:started+300000});
   }
   if(needed.some(path=>!(images.get(path)?.renewAfter>started)))delaySigning();
  }).catch(delaySigning);
  signing=batch;
  try{await batch}finally{if(signing===batch)signing=null}
 }

 function delaySigning(){signAgainAfter=Date.now()+10000+Math.random()*5000}

 async function request(action,body={}){
  const session=await ready();
  if(action==='submit'){
   const bytes=Uint8Array.from(atob(body.image),c=>c.charCodeAt(0));
   const path=session.user.id+'/'+crypto.randomUUID()+'.jpg';
   unwrap(await client.storage.from('gallery').upload(path,new Blob([bytes],{type:'image/jpeg'})));
   body={path};
  }
  const data=unwrap(await client.rpc('gallery_api',{action,payload:body}));
  if(!data.works||(admin&&action==='state'))return data;
  await signImages(data.works.map(work=>work.path));
  const works=data.works.filter(work=>{
   const cached=images.get(work.path);
   if(!cached||cached.expires<=Date.now())return false;
   work.image=cached.url;
   return true;
  });
  const imagesUnavailable=works.length!==data.works.length;
  if(admin&&imagesUnavailable)throw Error('Не удалось загрузить изображения. Попробуйте еще раз.');
  return {...data,works,imagesUnavailable};
 }
 window.galleryCloud={request,client,ready};
})();
