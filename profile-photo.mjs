// Shared only by the test candidates. No automatic network or database access.
const saves = new Set();
let editorOpen = false;
const copy = {
 pt: {title:'Recortar imagem',cancel:'Cancelar',confirm:'Confirmar recorte',invalid:'Escolha uma imagem JPEG, PNG, WebP, GIF, AVIF ou BMP válida.',large:'A imagem deve ter até 10 MB e 40 milhões de pixels.',read:'Não foi possível abrir esta imagem. Escolha outro arquivo.',editor:'Não foi possível abrir o editor de imagem. Tente novamente.',busy:'Aguarde a atualização da foto terminar.',processing:'Processando...',failed:'Não foi possível salvar a foto. A foto anterior foi mantida.',success:'Foto atualizada!',crop:'Não foi possível processar a imagem.'},
 es: {title:'Recortar imagen',cancel:'Cancelar',confirm:'Confirmar recorte',invalid:'Elija una imagen JPEG, PNG, WebP, GIF, AVIF o BMP válida.',large:'La imagen debe tener hasta 10 MB y 40 millones de píxeles.',read:'No se pudo abrir esta imagen. Elija otro archivo.',editor:'No se pudo abrir el editor de imagen. Inténtelo de nuevo.',busy:'Espere a que termine la actualización de la foto.',processing:'Procesando...',failed:'No se pudo guardar la foto. Se mantuvo la foto anterior.',success:'¡Foto actualizada!',crop:'No se pudo procesar la imagen.'},
 en: {title:'Crop image',cancel:'Cancel',confirm:'Confirm crop',invalid:'Choose a valid JPEG, PNG, WebP, GIF, AVIF or BMP image.',large:'Images must be at most 10 MB and 40 million pixels.',read:'Could not open this image. Choose another file.',editor:'Could not open the image editor. Try again.',busy:'Wait for the photo update to finish.',processing:'Processing...',failed:'Could not save the photo. The previous photo was kept.',success:'Photo updated!',crop:'Could not process the image.'}
};
const words=lang=>copy[lang]||copy.pt;
export function validatePhotoFile(file,lang='pt') {
 const t=words(lang);
 if(!file||!/^image\/(jpeg|png|webp|gif|avif|bmp)$/i.test(file.type))throw Error(t.invalid);
 if(!file.size||file.size>10*1024*1024)throw Error(t.large);
}
export async function openPhotoCropper(file,{modal,onCropped,toast,lang='pt',quality=.86,loadAssets,useHistory=false}={}) {
 const t=words(lang);
 if(editorOpen||saves.size){toast(t.busy,true);return;}
 let objectUrl,cropper,timer,closed=false,priorUrl,historyToken;
 const cleanup=()=>{if(closed)return;closed=true;clearTimeout(timer);cropper?.destroy();if(objectUrl)URL.revokeObjectURL(objectUrl);modal?.classList.remove('active');modal?.replaceChildren();window.removeEventListener('popstate',onBack);if(historyToken&&history.state?.photoEditor===historyToken)history.replaceState(null,'',priorUrl);editorOpen=false;};
 const onBack=()=>cleanup();
 try {
  validatePhotoFile(file,lang);editorOpen=true;
  if(loadAssets)await loadAssets();
  if(!modal||typeof globalThis.Cropper!=='function')throw Error(t.editor);
  modal.innerHTML=`<header class="modal-header"><button type="button" id="closeCropperModal" aria-label="${t.cancel}">×</button><span class="modal-title">${t.title}</span></header><div class="modal-content-wrapper" style="padding:20px"><div id="cropper-container" style="padding:0;width:100%;height:min(60vh,440px);overflow:hidden"><img id="cropper-image" alt="${t.title}" style="max-width:100%;display:block"></div></div><div class="action-buttons" style="display:flex;gap:10px"><button type="button" class="btn-secondary" id="cancelCropBtn">${t.cancel}</button><button type="button" class="btn-primary" id="confirmCropBtn" disabled>${t.confirm}</button></div><p id="photo-editor-status" role="status" class="container"></p>`;
  const image=modal.querySelector('#cropper-image'),confirm=modal.querySelector('#confirmCropBtn');
  modal.classList.add('active');
  if(useHistory){priorUrl=location.href;historyToken=crypto.randomUUID();history.pushState({photoEditor:historyToken},'', '#crop');window.addEventListener('popstate',onBack);}
  modal.querySelector('#closeCropperModal').onclick=cleanup;modal.querySelector('#cancelCropBtn').onclick=cleanup;
  const fail=()=>{if(closed)return;toast(t.read,true);cleanup();};
  image.onerror=fail;
  image.onload=()=>{
   if(closed)return;clearTimeout(timer);image.onload=null;
   if(!image.naturalWidth||image.naturalWidth*image.naturalHeight>40_000_000){toast(t.large,true);cleanup();return;}
   try{cropper=new Cropper(image,{aspectRatio:1,viewMode:1,background:false,autoCropArea:1,ready(){if(!closed)confirm.disabled=false;}});}catch{fail();}
  };
  objectUrl=URL.createObjectURL(file);image.src=objectUrl;timer=setTimeout(fail,15000);
  confirm.onclick=async()=>{
   if(!cropper||confirm.disabled)return;
   confirm.disabled=true;modal.querySelector('#cancelCropBtn').disabled=true;modal.querySelector('#closeCropperModal').disabled=true;
   modal.querySelector('#photo-editor-status').textContent=t.processing;
   try{
    const canvas=cropper.getCroppedCanvas({width:256,height:256,imageSmoothingQuality:'high'});if(!canvas)throw Error(t.crop);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(!blob)throw Error(t.crop);
    // Keep editor locked until its callback finishes; existing form callbacks only stage a blob.
    await onCropped(blob);cleanup();
   }catch(error){toast(error?.message||t.crop,true);cleanup();}
  };
 }catch(error){toast(error?.message||t.editor,true);cleanup();}
}
export async function uploadProfilePhoto(blob,{storage,ref,uploadBytes,getDownloadURL,basePath}) {
 validatePhotoFile(blob);
 if(!basePath||!/^companies\/[^/]+\/(clients\/[^/]+|collectors\/[^/]+|assets)$/.test(basePath))throw Error('Destino da foto inválido.');
 const objectPath=`${basePath}/profile-${crypto.randomUUID()}.jpg`,objectRef=ref(storage,objectPath);
 await uploadBytes(objectRef,blob,{contentType:'image/jpeg'});
 return {url:await getDownloadURL(objectRef),objectPath};
}
export async function saveProfilePhoto(blob,{storage,ref,uploadBytes,getDownloadURL,basePath,write,images=[],toast,lang='pt',onSuccess}={}) {
 const t=words(lang);if(saves.has(basePath)){toast(t.busy,true);return false;}
 saves.add(basePath);const snapshots=images.filter(Boolean).map(image=>({image,src:image.getAttribute('src')}));
 for(const {image}of snapshots){image.classList.add('loading');image.setAttribute('aria-busy','true');}
 try {
  const uploaded=await uploadProfilePhoto(blob,{storage,ref,uploadBytes,getDownloadURL,basePath});
  // Never overwrite the old object: a failed or uncertain database write cannot destroy the previous photo.
  await write(uploaded.url);
  for(const {image}of snapshots)image.src=uploaded.url;
  onSuccess?.(uploaded.url);toast(t.success);return true;
 }catch(error){
  console.error('Falha na atualização de foto:',error);
  for(const {image,src}of snapshots){if(src===null)image.removeAttribute('src');else image.src=src;}
  toast(t.failed,true);return false;
 }finally{for(const {image}of snapshots){image.classList.remove('loading');image.removeAttribute('aria-busy');}saves.delete(basePath);}
}
