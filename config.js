/* Mix Live web: as chaves ficam cifradas (AES-256-GCM) e só abrem com a senha. */
(function(){
var B={"s":"epqNNlm6RrsYHACcEttDmg==","i":"ZWdfw6NI9OO3irW0","c":"cye5FvN6+N0jSw/amQvp/StpWYxPJtNDkcYT6a3k1sdYVWx5PTZQBQq7IXAlSrCaVUso71F8uIb1FNKwzLnYzVuTO0n6tuWuPgxASCis38G954eIAg8Fq/Bve2iOwqdkWN4mbbBjTBL1TA5BBnBGTWNkncgLFQmbIqTYBbdrD+sx/X3g0KPkzM8wXuvlr9kgbb1e2g7BKS+2DOV/vxSxC2CqUAmnEbxJqMgeS0ICzk5MD2CvGH6MbNSMpby5Fuo/9nx1VT88tg8EQ6Jitpp5cT9OL4TWlcaixiK8P5obka+IdQWJ+Nud3Jb/QhcMSKnz43GUqIDAQDwKi77xsbH3FHn7sxn/vNQUb6dkDYW60J20PmHnvEqdUoBPjTkGbvWidvNHfQK2m8FSNDqKVEZOLsGf2M4AbQnKe96Z0D28iGebJa5QPR+ztRGQbsmLcKNqPyMPOJrbdljmL07uwWrp6aJaJnftCs71oT78hXHxoS37mTSQsu1TLrqIOgBqkMGL1DmlNgeJJXStmelplqs1F/y7TiqJY5fZRwah3OHJ+D5DV9IeZJ1AjcvH","n":310000};
try{var c=localStorage.getItem("mixCfgWeb");if(c){window.MIX_CONFIG=JSON.parse(c);return;}}catch(e){}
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
abrir(i.value.trim().toLowerCase()).then(function(t){try{localStorage.setItem("mixCfgWeb",t);}catch(e){}location.reload();})
.catch(function(){m.style.color="#ff8f7a";m.textContent="Senha errada. Confira e tente de novo.";});});i.focus();}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",tela);else tela();
})();
