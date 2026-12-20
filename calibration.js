/* Relative rank calibration against a user's trusted chart ordering. Lower rank = easier. */
(function(root){
  'use strict';
  function loss(charts, refs, E){
    var scored=charts.map(function(c){return {rank:c.rank,score:E.analyze(c.parsed,c.rate||1,{speedMode:c.speedMode||'bpm*sv',classRefs:refs}).composite};}),s=0;
    for(var i=0;i<scored.length;i++)for(var j=i+1;j<scored.length;j++){
      var want=scored[i].rank-scored[j].rank,got=scored[i].score-scored[j].score;
      if(want*got<0)s+=1+Math.abs(want);
    }
    return s;
  }
  function fit(charts,E){
    if(!charts||charts.length<3)throw new Error('Calibration needs at least three trusted charts.');
    var refs={};E.CLASS_IDS.forEach(function(id){refs[id]=E.CLASS_PARAMS[id].ref;});
    var best=loss(charts,refs,E),step=.25,moved=true;
    while(step>.015){moved=false;E.CLASS_IDS.forEach(function(id){[1,-1].forEach(function(dir){var old=refs[id];refs[id]=old*Math.exp(dir*step);var next=loss(charts,refs,E);if(next<best){best=next;moved=true;}else refs[id]=old;});});if(!moved)step/=2;}
    return {refs:refs,loss:best,charts:charts.length,order:charts.map(function(c){return {rank:c.rank,label:c.label||'',composite:E.analyze(c.parsed,c.rate||1,{speedMode:c.speedMode||'bpm*sv',classRefs:refs}).composite};}).sort(function(a,b){return a.rank-b.rank;})};
  }
  var api={fit:fit,loss:loss};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ManiaCalibration=api;
})(typeof self!=='undefined'?self:this);
