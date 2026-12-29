#!/usr/bin/env python3
"""Regression contract for the release-corrected COT Intelligence runtime."""
from __future__ import annotations
import json
from pathlib import Path
from cftc_release_calendar import release_date
ROOT=Path(__file__).resolve().parent;WC=ROOT/'worldclass';CURRENT=WC/'cot-current-state.json';REGISTRY=WC/'cot-edge-registry.json';ACTIVE=WC/'cot-active-edges.json';CROSS=WC/'cot-cross-market.json';PROV=WC/'cot-research-provenance.json';POLICY=ROOT/'config'/'cot_edge_promotion_policy.json';HTML=ROOT/'worldclass_dashboard.html';LIGHT_CSS=WC/'cot-intelligence-light.css';EDGE_MODEL=WC/'current-edge-model.js';EDGE_JS=WC/'current-edge-command.js';EDGE_CSS=WC/'current-edge-command.css';MOBILE_CSS=WC/'mobile-ux.css';MOBILE_RUNTIME=WC/'mobile-ux-runtime.js';REPORT_TAXONOMY_JS=WC/'report-taxonomy.js';REPORT_TAXONOMY_CSS=WC/'report-taxonomy.css'
HORIZONS=['monday','tuesday','wednesday','thursday','friday','1w','2w','3w','4w','6w','8w','13w','26w','39w','52w'];MARKETS=['sp500','nq','vix','rty','dow','gold','silver'];WEEKDAYS={'monday','tuesday','wednesday','thursday','friday'};FORWARD={'1w','2w','4w','13w','26w'};PRIMARY_DATASET={'sp500':'tff','nq':'tff','vix':'tff','rty':'tff','dow':'tff','gold':'disaggregated','silver':'disaggregated'};NONREPORTABLE_ACTORS={'non_reportable','nonreportable'}
def load(path):assert path.exists() and path.stat().st_size>100,path;return json.loads(path.read_text(encoding='utf-8'))
def close(a,b,tol=1e-5):return abs(float(a)-float(b))<=tol*max(1.0,abs(float(a)),abs(float(b)))
def active_event_fingerprint(row):
 metric=next((m for m in row.get('metrics') or [] if m.get('horizon')=='1w'),{})
 def num(value,absolute=False):
  if value is None:return None
  value=round(float(value),8)
  return abs(value) if absolute else value
 return (num(row.get('current_delta_net_contracts'),True),num(row.get('current_delta_net_oi_pp'),True),num(row.get('current_change_percentile')),int(row.get('selected_threshold') or 0),num(metric.get('conditional_return_pct')),num(metric.get('baseline_return_pct')),num(metric.get('excess_vs_baseline_pp')),int(metric.get('n') or 0),int(metric.get('independent_n') or 0))
def main():
 current=load(CURRENT);registry=load(REGISTRY);active=load(ACTIVE);cross=load(CROSS);prov=load(PROV);policy=load(POLICY)
 assert current['information_contract']['lookahead_safe'] is True;assert current['information_contract']['strict_release_alignment'] is True;assert current['production_model_changed'] is False
 assert registry['research_generation']==active['research_generation']==cross['research_generation']==prov['research_generation']=='release-corrected-v2';assert prov['historical_research_frozen'] is True;assert registry['automatic_promotion_allowed'] is False;assert active['automatic_promotion_allowed'] is False;assert cross['governance']['automatic_promotion_allowed'] is False
 states=current.get('actor_states') or {};assert len(states)==59
 for key,row in states.items():
  assert key==row['series'];report=row['report_date_tuesday'];assert row['release_date_friday']==release_date(report).isoformat();assert row.get('availability_at_utc') and row.get('release_calendar_hash')
  for field in ('position_percentile','change_magnitude_percentile'):
   value=row.get(field);assert value is None or 0<=float(value)<=100
  long_v,short_v,net_v=row.get('long_contracts'),row.get('short_contracts'),row.get('net_contracts')
  if long_v is not None and short_v is not None and net_v is not None:assert close(float(long_v)-float(short_v),net_v)
 assert registry['horizons']==HORIZONS;assert len(registry.get('actors') or {})==59;counts=registry['research_counts'];assert counts['actor_horizon_cells']==885;assert counts['market_oi_horizon_cells']==105;assert counts['threshold_metrics']==12390
 detail_series=set();detail_cells=0;oi_cells=0
 for market in MARKETS:
  detail=load(WC/'cot-edge-details'/f'{market}.json');assert detail['market']==market and detail['research_generation']=='release-corrected-v2';detail_cells+=len(detail['actors']);oi_cells+=len(detail.get('market_oi') or {})
  for row in detail['actors']:
   detail_series.add(row['series']);metric=row.get('best_overall') or {};n=int(metric.get('independent_n') or 0)
   if n<15:assert metric.get('evidence_status')=='INSUFFICIENT_N'
   assert metric.get('sample_grade') in {'FULL','SAMPLE_WARNING','RESEARCH_ONLY','INSUFFICIENT'}
 assert detail_cells==885 and oi_cells==105 and len(detail_series)==59
 assert active['schema_version']==6;assert active['governance']['automatic_promotion_allowed'] is False;assert active['governance']['nested_threshold_policy'].startswith('one evidence-best crossed threshold');assert 'aggregate mirror rows are excluded' in active['governance']['mechanical_dependency_policy']
 total_active=0;seen=set();event_fingerprints={}
 for market,block in (active.get('by_market') or {}).items():
  for row in block.get('active_thresholds') or []:
   actor=row['series'].rsplit(':',1)[-1];assert row.get('actor_role')!='AGGREGATE_CONTEXT';assert actor not in NONREPORTABLE_ACTORS or row.get('dataset')==PRIMARY_DATASET[market]
   fingerprint=(market,active_event_fingerprint(row));assert fingerprint not in event_fingerprints,(market,event_fingerprints.get(fingerprint),row['series']);event_fingerprints[fingerprint]=row['series']
   total_active+=1;assert row['series'] not in seen;seen.add(row['series']);assert float(row['current_change_percentile'])>=float(row['selected_threshold']);assert row['direction'] in {'ADD','CUT'}
   selections=row.get('horizon_selections') or {};profiles=row.get('threshold_profiles') or {};assert FORWARD<=set(selections)
   assert int(row['selected_threshold'])==int(selections['1w']['selected_threshold'])
   for horizon,selection in selections.items():
    threshold=int(selection['selected_threshold']);assert float(row['current_change_percentile'])>=threshold;assert str(threshold) in profiles
    profile={m['horizon']:m for m in profiles[str(threshold)]};assert horizon in profile
    selected_metric=profile[horizon];assert selected_metric.get('evidence_status')==selection.get('evidence_status');assert int(selected_metric.get('independent_n') or 0)==int(selection.get('independent_n') or 0);assert close(selected_metric.get('excess_vs_baseline_pp') or 0,selection.get('excess_vs_baseline_pp') or 0)
   metrics={m['horizon']:m for m in row.get('metrics') or []};assert FORWARD<=set(metrics);assert set(metrics)<=WEEKDAYS|FORWARD
   for h,m in metrics.items():
    assert {'conditional_return_pct','excess_vs_baseline_pp','n'}<=set(m)
    if h in FORWARD:assert {'baseline_return_pct','median_return_pct','positive_rate_pct','avg_drawdown_pct','worst_drawdown_pct','evidence_status','independent_n','family_fdr_q','global_fdr_q'}<=set(m)
 assert total_active==int(active.get('active_threshold_count') or 0) and total_active<=59;assert ACTIVE.stat().st_size<=200000
 # Weekly data changes the crossed thresholds, so check the selection rule rather than one week's values.
 rank={'GLOBAL_FDR':5,'FAMILY_FDR':4,'NONOVERLAP_CONFIRMED':3,'HOLDOUT_DIRECTION_CONFIRMED':2,'DISCOVERY_ONLY':1}
 key=lambda m,t:(rank.get(str(m.get('evidence_status') or 'DISCOVERY_ONLY'),0),1 if int(m.get('independent_n') or 0)>=15 else 0,t,int(m.get('independent_n') or 0))
 for block in (active.get('by_market') or {}).values():
  for row in block.get('active_thresholds') or []:
   for horizon,selection in row['horizon_selections'].items():
    options={int(t):{m['horizon']:m for m in metrics}.get(horizon) for t,metrics in row['threshold_profiles'].items()}
    best=max((key(m,t),t) for t,m in options.items() if m)[1];assert int(selection['selected_threshold'])==best,(row['series'],horizon,selection,best)
 assert cross['governance']['status']=='DISCOVERY_ONLY';assert policy['automatic_weight_changes'] is False
 html=HTML.read_text(encoding='utf-8')
 for marker in ('data-cot-intelligence-asset="css"','data-cot-intelligence-asset="light-css"','data-cot-intelligence-asset="js"','data-cot-intelligence-asset="report-taxonomy-css"','data-cot-intelligence-asset="report-taxonomy-js"','data-cot-intelligence-asset="current-edge-model"','data-cot-intelligence-asset="current-edge-js"','data-cot-intelligence-asset="mobile-ux-css"','data-cot-intelligence-asset="mobile-ux-runtime"','data-cot-intelligence-asset="v2-copy-js"'):assert marker in html
 report_taxonomy_js=REPORT_TAXONOMY_JS.read_text(encoding='utf-8');report_taxonomy_css=REPORT_TAXONOMY_CSS.read_text(encoding='utf-8')
 assert 'financialDataset' in report_taxonomy_js and 'disaggregated' in report_taxonomy_js and 'transformRegime' in report_taxonomy_js and 'transformDetail' in report_taxonomy_js
 assert 'report-taxonomy-control' in report_taxonomy_css and 'data-report-dataset' not in report_taxonomy_css
 edge_model=EDGE_MODEL.read_text(encoding='utf-8');assert 'GLOBAL_FDR' in edge_model and 'NONOVERLAP_CONFIRMED' in edge_model and 'historical excess' in edge_model;assert 'PRIMARY_DATASET' in edge_model and 'NONREPORTABLE_ACTORS' in edge_model and 'isCanonicalActiveRow' in edge_model
 mobile_runtime=MOBILE_RUNTIME.read_text(encoding='utf-8');mobile_css=MOBILE_CSS.read_text(encoding='utf-8')
 assert 'mobileUxReady' in mobile_runtime and 'repeat(4, minmax(0, 1fr))' in mobile_css
 assert '100vw' not in mobile_runtime and '100vw' not in mobile_css, 'Mobile panels must fit their container, including gutters and scrollbars'
 for path,limit in {CURRENT:200000,REGISTRY:650000,ACTIVE:200000,CROSS:180000,PROV:100000,WC/'cot-intelligence.js':70000,WC/'cot-intelligence.css':50000,LIGHT_CSS:20000,EDGE_MODEL:36000,EDGE_JS:75000,EDGE_CSS:40000,MOBILE_CSS:30000,MOBILE_RUNTIME:12000,REPORT_TAXONOMY_JS:32000,REPORT_TAXONOMY_CSS:10000}.items():assert path.stat().st_size<=limit,(path,path.stat().st_size,limit)
 print(f'COT Intelligence v2 PASS · actors={len(states)} actor_cells={detail_cells} oi_cells={oi_cells} active={total_active} active_bytes={ACTIVE.stat().st_size}')
if __name__=='__main__':main()
