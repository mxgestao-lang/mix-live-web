/* Mix Live web: as chaves ficam cifradas (AES-256-GCM) e só abrem com a senha. */
(function(){
var B={"s":"B7qWdIkfADyeHFDs7Gra+Q==","i":"lFIR4yXgucFj1rx0","c":"T+6boqRRkc31Ri3vMpbxyguxlxZP/IPHsM80L7ldSVii8GeO0SSrwossx5INv+EwcmC71oJDcfJdChvvw2YZFSGLRMUdyYe8w+SZ8Et2geZ14nhRcb/ewAY1Sf9HewktytNFWRTfOqjaBfujV3xTDJLkPjzxuM+HqvlW/fXZ/MrPN0GvyiDU0l13I/hS/7XSwMsg0/q2mNuwQSz5JULgfCX8ldvyum5skKpJWPTvKRzZdDAFQzAJFdFYdSh1W+kqSJj4ROKoCrge1AogIzatFciUKi/qzbIWNMknKY3aCO7mKkR3dSGsC5q62XtL9QYakLKo0h2xiwWvi2dT2Zl2iUh80jhdfCj1rRszeCW0krf0f1BWiPT0LmW8ZQsXjkORF70jJDMAzGb1gz/zlzizzPBO0cu07nwVgppird5uop6IGL+wzqthNIUR8jRbJmMoOr/7LASHF+Q1gk9f30jbEm4xMRs8M6AlOsS6XKpI9MAciMgCg7KdQVWjt+CuTlndGkGKNRxHhEsxRMfdHCPUF0sqcjChXFiHdqAlNU51/kv2WHPsGWFZDcuui2sZAij18NgrI0afNOp1CF0JH7sTqaTPXDr6Cicvn7LWt7CZC6dVuQYDvqHX8+hfH1sQBc3N6Pjm","n":310000};
var CK="mixCfgWeb:"+B.c.slice(0,16);try{var c=localStorage.getItem(CK);if(c){window.MIX_CONFIG=JSON.parse(c);return;}}catch(e){}
window.MIX_CONFIG={};window.MIX_TRANCADO=true;
function b(x){return Uint8Array.from(atob(x),function(ch){return ch.charCodeAt(0);});}
async function abrir(senha){var k=await crypto.subtle.importKey("raw",new TextEncoder().encode(senha),"PBKDF2",false,["deriveKey"]);
var ak=await crypto.subtle.deriveKey({name:"PBKDF2",salt:b(B.s),iterations:B.n,hash:"SHA-256"},k,{name:"AES-GCM",length:256},false,["decrypt"]);
var pt=await crypto.subtle.decrypt({name:"AES-GCM",iv:b(B.i)},ak,b(B.c));return new TextDecoder().decode(pt);}
function tela(){var d=document.createElement("div");d.id="trancaWeb";
d.innerHTML='<form style="max-width:340px;width:100%;display:flex;flex-direction:column;gap:14px;text-align:center"><div style="font:700 26px Sora,system-ui,sans-serif;color:#FF9A3C">Mix Live</div><div style="color:#cbb8a6;font:15px Inter,system-ui,sans-serif">Digite a senha de acesso. Só precisa fazer isso uma vez neste aparelho.</div><input id="trancaSenha" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="senha" style="font:18px system-ui;padding:14px 16px;border-radius:14px;border:1px solid #5a3a1c;background:#140c06;color:#fff;text-align:center"><button type="submit" style="font:600 17px system-ui;padding:14px;border:0;border-radius:14px;background:#FF8A1F;color:#1A0A00">Entrar</button><div id="trancaMsg" style="min-height:20px;color:#ff8f7a;font:14px system-ui"></div></form>';
d.style.cssText="position:fixed;inset:0;z-index:99999;background:#06080B;display:flex;align-items:center;justify-content:center;padding:24px";
document.body.appendChild(d);var f=d.querySelector("form"),m=d.querySelector("#trancaMsg"),i=d.querySelector("#trancaSenha");
f.addEventListener("submit",function(ev){ev.preventDefault();m.style.color="#cbb8a6";m.textContent="Abrindo…";
abrir(i.value.trim().toLowerCase()).then(function(t){try{localStorage.setItem(CK,t);localStorage.removeItem("mixCfgWeb");}catch(e){}location.reload();})
.catch(function(){m.style.color="#ff8f7a";m.textContent="Senha errada. Confira e tente de novo.";});});i.focus();}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",tela);else tela();
})();
