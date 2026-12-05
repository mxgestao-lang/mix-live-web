/* Mix Live web: as chaves ficam cifradas (AES-256-GCM) e só abrem com a senha. */
(function(){
var B={"s":"Hd/ipoqKIVE38WE0okzOww==","i":"nbYTsmES43kGWCPR","c":"spyerJddzOmPpY4/W9oXi+1jk4ICMfSziYgpzsKxGcAKpi+mPnrVdiSdEIEhcQppYRuMKKZXkH5goJQAX1hbHQERZt14p4p1PuoJU9YRb7dreTtXmNZGRkGq7s1NE59Kz5gpHRzEa07NrfIpowyD2ZbR7qgy4NEq4RKXU6ChG5rXMohsPqIVsLmApy/wLktL+FY6yuyJVVTviB1lWg1xdg==","n":310000};
var CK="mixCfgWeb:"+B.c.slice(0,16);try{for(var q=localStorage.length-1;q>=0;q--){var kk=localStorage.key(q);if(kk&&kk.indexOf("mixCfgWeb")===0&&kk!==CK)localStorage.removeItem(kk);}}catch(e){}try{var c=localStorage.getItem(CK);if(c){window.MIX_CONFIG=JSON.parse(c);return;}}catch(e){}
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
