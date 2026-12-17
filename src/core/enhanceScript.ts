/**
 * 导出文档时附带的内联增强脚本（可选执行）：
 * 把大体积的 data: 音视频换成 blob: URL，改善拖动进度、内存占用与 iOS Safari 兼容性。
 * 无脚本时 data: URI 本身也能正常播放/显示。
 */
export const ENHANCE_SCRIPT = `(function(){try{document.querySelectorAll('video[src^="data:"],audio[src^="data:"]').forEach(function(el){var s=el.getAttribute('src');var m=/^data:([^;,]+)(?:;[^,]*)?;base64,([\\s\\S]*)$/.exec(s);if(!m)return;var b=atob(m[2]);var u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);var url=URL.createObjectURL(new Blob([u],{type:m[1]}));el.setAttribute('src',url);});}catch(e){}try{document.addEventListener('click',function(e){var t=e.target;if(!t||!t.closest)return;var m=t.closest('.ld-doc span.ld-mask');if(m)m.classList.toggle('revealed');});}catch(e){}})();`