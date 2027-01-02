#!/usr/bin/env python3
"""Select a compact current COT edge stack from release-corrected v2 evidence.

Nested percentile triggers are one current event, not independent signals, but
the evidence-best crossed threshold can differ by forward horizon.  The old
runtime selected one threshold using its best classification across *any*
horizon and then reused that threshold at 1W/2W/etc.  That made a threshold
validated at (say) 13W appear authoritative at 1W even when its 1W cell was only
discovery evidence.

Schema v6 keeps one actor row, but records the evidence-best crossed threshold
for every forward horizon.  Only threshold profiles actually selected by at
least one forward horizon are materialized, keeping the runtime compact while
allowing the UI to show a coherent weekday/forward profile for the exact
threshold selected at the user's horizon.
"""
from __future__ import annotations
import json
from collections import defaultdict
from pathlib import Path
from typing import Any
ROOT=Path(__file__).resolve().parent;WC=ROOT/'worldclass';RESEARCH=WC/'research';CURRENT=WC/'cot-current-state.json';REGISTRY=WC/'cot-edge-registry-v2.json';INFERENCE=RESEARCH/'cot-threshold-inference-v2.json';ACTOR=RESEARCH/'cot-actor-event-research.json';OUT=WC/'cot-active-edges-v2.json';WEEKDAYS=('monday','tuesday','wednesday','thursday','friday');FORWARD=('1w','2w','4w','13w','26w');ACTIVE_HORIZONS=WEEKDAYS+FORWARD;RANK={'GLOBAL_FDR':5,'FAMILY_FDR':4,'NONOVERLAP_CONFIRMED':3,'HOLDOUT_DIRECTION_CONFIRMED':2,'DISCOVERY_ONLY':1};PRIMARY_DATASET={'sp500':'tff','nq':'tff','vix':'tff','rty':'tff','dow':'tff','gold':'disaggregated','silver':'disaggregated'};NONREPORTABLE_ACTORS={'non_reportable','nonreportable'}
def load(path):
 payload=json.loads(path.read_text(encoding='utf-8'))
 if not isinstance(payload,dict):raise RuntimeError(path)
 return payload
def actor_key(row):return str(row.get('series') or '').rsplit(':',1)[-1]
def canonical_active_rows(market,rows):
 primary=PRIMARY_DATASET.get(market);out=[]
 for row in rows:
  role=str(row.get('actor_role') or '');actor=actor_key(row)
  if role=='AGGREGATE_CONTEXT':continue
  if actor in NONREPORTABLE_ACTORS and primary and str(row.get('dataset') or '')!=primary:continue
  out.append(row)
 return out
def presentation(actor,series,direction,threshold,horizon):
 grid=((((actor.get('individual_actor_thresholds') or {}).get(series) or {}).get(direction) or {}).get('threshold_grid') or {}).get(str(threshold)) or {};m=((grid.get('holdout_2022_plus') or {}).get(horizon) or {});return {'n':m.get('n'),'conditional_return_pct':m.get('mean_pct'),'median_return_pct':m.get('median_pct'),'positive_rate_pct':m.get('positive_rate_pct'),'baseline_return_pct':m.get('unconditional_mean_pct'),'excess_vs_baseline_pp':m.get('edge_vs_unconditional_pct'),'avg_drawdown_pct':m.get('avg_drawdown_pct'),'worst_drawdown_pct':m.get('worst_drawdown_pct')}
def metric_payload(actor,series,direction,threshold,horizon,inf):
 p=presentation(actor,series,direction,threshold,horizon)
 if horizon in WEEKDAYS:return {'horizon':horizon,'n':p.get('n'),'conditional_return_pct':p.get('conditional_return_pct'),'excess_vs_baseline_pp':p.get('excess_vs_baseline_pp')}
 return {'horizon':horizon,**p,'evidence_status':inf.get('classification'),'independent_n':inf.get('independent_n'),'family_fdr_q':inf.get('family_fdr_q'),'global_fdr_q':inf.get('global_fdr_q')}
def sample_band(n):
 n=int(n or 0)
 return 1 if n>=15 else 0
def horizon_rank(edge,inf,metric):
 """Select one nested trigger without optimizing on realized edge magnitude."""
 cls=str(inf.get('classification') or 'DISCOVERY_ONLY');n=int(inf.get('independent_n') or 0);threshold=int(edge.get('threshold') or 0)
 return (RANK.get(cls,0),sample_band(n),threshold,n)
def main():
 current=load(CURRENT);registry=load(REGISTRY);inference=load(INFERENCE);actor=load(ACTOR)
 for name,payload in (('registry',registry),('inference',inference),('actor',actor)):
  if payload.get('research_generation')!='release-corrected-v2':raise RuntimeError(f'active v2 refuses non-corrected {name}')
 inf_by_key=defaultdict(dict)
 for metric in inference.get('metrics') or []:inf_by_key[(str(metric.get('series')),str(metric.get('direction')),int(metric.get('threshold') or 0))][str(metric.get('horizon'))]=metric
 states=current.get('actor_states') or {};crossed=defaultdict(list)
 for edge in (registry.get('threshold_edges') or {}).values():
  series=str(edge.get('series') or '');state=states.get(series)
  if not state:continue
  direction=str(state.get('direction') or 'FLAT');magnitude=state.get('change_magnitude_percentile');threshold=int(edge.get('threshold') or 0)
  if direction==edge.get('direction') and magnitude is not None and threshold>0 and float(magnitude)>=threshold:crossed[series].append(edge)
 by_market=defaultdict(list)
 for series,edges in crossed.items():
  state=states[series];direction=str(state.get('direction') or 'FLAT');selections={};selected_edges={}
  for horizon in FORWARD:
   candidates=[]
   for edge in edges:
    threshold=int(edge.get('threshold') or 0);inf=inf_by_key.get((series,direction,threshold),{}).get(horizon)
    if not inf:continue
    metric=metric_payload(actor,series,direction,threshold,horizon,inf);candidates.append((horizon_rank(edge,inf,metric),edge,inf,metric))
   if not candidates:continue
   _,edge,inf,metric=max(candidates,key=lambda item:item[0]);threshold=int(edge.get('threshold') or 0);selected_edges[threshold]=edge
   selections[horizon]={'selected_threshold':threshold,'evidence_status':str(inf.get('classification') or 'DISCOVERY_ONLY'),'independent_n':inf.get('independent_n'),'excess_vs_baseline_pp':metric.get('excess_vs_baseline_pp')}
  if not selections:continue
  profiles={}
  for threshold in sorted(selected_edges):
   evidence=inf_by_key.get((series,direction,threshold),{});metrics=[]
   for horizon in ACTIVE_HORIZONS:
    inf=evidence.get(horizon)
    if inf:metrics.append(metric_payload(actor,series,direction,threshold,horizon,inf))
   profiles[str(threshold)]=metrics
  compat=selections.get('1w') or next((selections[h] for h in FORWARD if h in selections),None)
  threshold=int(compat['selected_threshold']);edge=selected_edges[threshold];metrics=profiles[str(threshold)];cls=str(compat.get('evidence_status') or 'DISCOVERY_ONLY')
  row={'series':series,'dataset':edge.get('dataset'),'actor_label':state.get('actor_label'),'actor_role':edge.get('actor_role'),'direction':direction,'current_position_percentile':state.get('position_percentile'),'current_change_percentile':state.get('change_magnitude_percentile'),'current_delta_net_contracts':state.get('delta_net_contracts'),'current_delta_net_oi_pp':state.get('delta_net_oi_pp'),'selected_threshold':threshold,'historical_classification':cls,'evidence_status':cls,'metrics':metrics,'horizon_selections':selections,'threshold_profiles':profiles};by_market[str(edge.get('market'))].append(row)
 output={'schema_version':6,'research_generation':'release-corrected-v2','information_contract_version':'cftc-public-availability-v2','source_registry':'cot-edge-registry-v2.json','pp_definition':'percentage points versus unconditional holdout return, not an absolute price forecast','governance':{'production_model_changed':False,'automatic_promotion_allowed':False,'nested_threshold_policy':'one evidence-best crossed threshold per actor series and forward horizon; evidence class first, independent-sample eligibility second, then highest crossed percentile','mechanical_dependency_policy':'aggregate mirror rows are excluded from independent active-condition counts; non-reportable uses the canonical market dataset only','weekday_metric_schema':'horizon,n,conditional_return_pct,excess_vs_baseline_pp','forward_metric_schema':'full ledger/display fields for 1w,2w,4w,13w,26w','materialized_horizons':list(ACTIVE_HORIZONS),'threshold_profiles':'only thresholds selected by at least one forward horizon are materialized; weekday/forward path uses the same selected threshold','continuous_metrics':'full 15-horizon context remains lazy in corrected detail payloads'},'by_market':{},'active_edge_count':0,'active_threshold_count':0,'production_model_changed':False,'automatic_promotion_allowed':False}
 for market,rows in sorted(by_market.items()):
  rows=canonical_active_rows(market,rows)
  def rank_key(row):
   sel=(row.get('horizon_selections') or {}).get('1w') or {};cls=RANK.get(str(sel.get('evidence_status') or 'DISCOVERY_ONLY'),0);n=int(sel.get('independent_n') or 0);edge=abs(float(sel.get('excess_vs_baseline_pp') or 0));return (-cls,-sample_band(n),-edge,-n,-float(row.get('current_change_percentile') or 0),str(row.get('series')))
  rows.sort(key=rank_key);output['by_market'][market]={'active_thresholds':rows,'continuous_context':[]};output['active_edge_count']+=len(rows)
 output['active_threshold_count']=output['active_edge_count'];OUT.write_text(json.dumps(output,separators=(',',':'),sort_keys=True)+'\n',encoding='utf-8')
 if OUT.stat().st_size>200000:raise RuntimeError(f'active-edge v2 runtime too large: {OUT.stat().st_size}')
 print(f'Saved {OUT} · active={output["active_edge_count"]} · bytes={OUT.stat().st_size}')
if __name__=='__main__':main()
