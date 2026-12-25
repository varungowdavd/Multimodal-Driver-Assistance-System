'use strict';
(function(){
  const links=[...document.querySelectorAll('[data-view]')];
  const title=document.getElementById('viewTitle');
  const desc=document.getElementById('viewDescription');
  const views={
    overview:{title:'Cockpit',description:'Control your virtual vehicle and voice assistant.',panels:['vehicle','voice']},
    monitor:{title:'Driver vision',description:'Live camera, fatigue observations and facial analysis.',panels:['soundControls','evidenceFusion','monitor','features']},
    proximity:{title:'Proximity',description:'Explore simulated nearby-vehicle notifications.',panels:['proximity']},
    vehicle:{title:'Vehicle studio',description:'Inspect the concept vehicle and its animated controls.',panels:['vehicle','voice']},
    voice:{title:'Voice assistant',description:'Hands-free English voice commands and virtual vehicle actions.',panels:['voice','vehicle']},
    analytics:{title:'Session analytics',description:'Review aggregate observation trends and local history.',panels:['analytics']},
    activity:{title:'Activity',description:'Review events from the current session.',panels:['activity']}
  };
  const ids=[...new Set(Object.values(views).flatMap(x=>x.panels))];
  function select(){
    const key=location.hash.slice(1);const current=views[key]?key:'overview';const view=views[current];
    document.body.dataset.view=current;
    for(const id of ids){const el=document.getElementById(id);if(el)el.hidden=!view.panels.includes(id);}
    title.textContent=view.title;desc.textContent=view.description;
    for(const link of links){if(link.dataset.view===current)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
    window.scrollTo(0,0);
  }
  document.getElementById('startCamera')?.addEventListener('click',()=>{location.hash='#monitor';});
  window.addEventListener('hashchange',select);select();
})();
