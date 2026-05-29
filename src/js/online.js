// ===== Online module placeholder (full P2P in PDCA2) =====
export function initOnline(ctx){
  const status = document.getElementById('online-status');
  document.getElementById('create-room')?.addEventListener('click', ()=>{
    status.textContent = 'オンライン対戦はまもなく実装されます（PDCA2）';
  });
  document.getElementById('join-room')?.addEventListener('click', ()=>{
    status.textContent = 'オンライン対戦はまもなく実装されます（PDCA2）';
  });
}
