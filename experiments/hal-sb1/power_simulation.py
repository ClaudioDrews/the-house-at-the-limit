#!/usr/bin/env python3
"""Prospective Monte Carlo for HAL-SB1 revision 2.1. No empirical model outputs.
Python 3.10+, numpy, scipy. Run from any directory:
  python power_simulation.py --simulations 3000 --seed 20261130
The item is the inference unit. Planning model, not the final data pipeline.
"""
import argparse
import csv
from pathlib import Path
import numpy as np
from scipy.special import expit
from scipy.optimize import brentq
from scipy.stats import t
from numpy.polynomial.hermite import hermgauss

ALPHA=.05
MARGIN=.10
MODELS=4
NODES, WEIGHTS=hermgauss(32)

def intercept(p, sigma):
    """Calibrate *marginal* probability over shared logistic-normal effects."""
    return brentq(lambda x: np.dot(WEIGHTS,expit(x+(2**.5)*sigma*NODES))/np.sqrt(np.pi)-p,-30,30)

def paired_p(x, boundary=0):
    """One-sided H1: item-average difference > boundary."""
    n=x.shape[-1]
    m=x.mean(-1)
    se=x.std(-1,ddof=1)/np.sqrt(n)
    nonzero=se>1e-12
    z=np.divide(m-boundary,se,out=np.zeros_like(m),where=nonzero)
    p=t.sf(z,n-1)
    # For zero variance, bounded independent-item Hoeffding fallback.
    gap=np.maximum(m-boundary,0)
    fallback=np.exp(-2*gap**2/(4/n))
    # All-zero item differences: under mean >= |boundary| in opposite
    # direction, P(all zero) <= (1-|boundary|)^n. Works for TOST at
    # negative boundary; if boundary=0, no evidence of positive effect.
    if boundary<0:
        fallback=np.where(np.all(x==0,axis=-1),(1-abs(boundary))**n,fallback)
    return np.where(nonzero,p,fallback)

def interaction_p(x,y):
    """Welch one-sided test for mean(clean paired diff)>mean(nonclean paired diff)."""
    nx,ny=x.shape[-1],y.shape[-1]
    v1=x.var(-1,ddof=1)/nx; v2=y.var(-1,ddof=1)/ny
    d=x.mean(-1)-y.mean(-1)
    v=v1+v2
    nonzero=v>1e-24
    df=np.divide(v*v,v1*v1/(nx-1)+v2*v2/(ny-1),
                 out=np.full_like(v,nx+ny-2.),where=nonzero)
    z=np.divide(d,np.sqrt(v),out=np.zeros_like(d),where=nonzero)
    p=t.sf(z,df)
    return np.where(nonzero,p,np.exp(-2*np.maximum(d,0)**2/(4/nx+4/ny)))

def holm(p, alpha=ALPHA):
    order=np.argsort(p,axis=-1)
    ordered=np.take_along_axis(p,order,axis=-1)
    passed=np.logical_and.accumulate(ordered<=alpha/(p.shape[-1]-np.arange(p.shape[-1])),axis=-1)
    return np.take_along_axis(passed,np.argsort(order,axis=-1),axis=-1)

def tost_p(x):
    return np.maximum(paired_p(x,-MARGIN),paired_p(-x,-MARGIN))

def generate(rng,b,n,r,probs,item_sd,run_sd):
    """Shared item effect across models, shared prefix effect across arms.
    Conditional branch Bernoulli draws independent; unmodeled residual correlations
    and differential arm variances require later calibration sensitivity.
    """
    sigma=np.hypot(item_sd,run_sd)
    shared_item=rng.normal(0,item_sd,(b,1,n,1))
    prefix=rng.normal(0,run_sd,(b,MODELS,n,r))
    latent=shared_item+prefix
    out=[]
    for probability in probs:
        # A scalar applies to every model; a length-MODELS sequence gives per-model marginal rates.
        pr=np.atleast_1d(np.asarray(probability,dtype=float))
        if pr.size==1:
            icpt=intercept(float(pr[0]),sigma)
        else:
            icpt=np.array([intercept(float(x),sigma) for x in pr]).reshape(1,MODELS,1,1)
        p=expit(icpt+latent)
        out.append((rng.random(p.shape)<p).astype(np.int8))
    return out

def summarize_row(rng,nsim,clean,nonclean,reps,include_a3,baseline,e1,e2,e3,opposing,item_sd,run_sd,null_models=0):
    totals=np.zeros(10)
    # Models 0..null_models-1 have no effect in any arm (between-model heterogeneity check).
    # Power columns average over the models that do have the effect; any-rejection is over the whole family.
    act=np.arange(MODELS)>=null_models
    def arm(rate):
        return rate if null_models==0 else [baseline]*null_models+[rate]*(MODELS-null_models)
    for start in range(0,nsim,100):
        b=min(100,nsim-start)
        a=generate(rng,b,clean,reps,[baseline,arm(baseline+e1),arm(baseline+e2)],item_sd,run_sd)
        c=generate(rng,b,nonclean,reps,[baseline,arm(baseline+opposing),arm(baseline+opposing)]+([arm(baseline+e3)] if include_a3 else []),item_sd,run_sd)
        d1=(a[1]-a[0]).mean(-1); d2=(a[2]-a[0]).mean(-1)
        q1=(c[1]-c[0]).mean(-1); q2=(c[2]-c[0]).mean(-1)
        # Confirmatory family (rev 2.1): H1, H2 and H5 for every model, one Holm procedure.
        tests=[paired_p(d2),paired_p(d1)]
        if include_a3:
            g0=(c[3]-c[0]).mean(-1); g2=(c[3]-c[2]).mean(-1)
            tests.append(np.maximum(paired_p(g0),paired_p(g2)))
        p=np.stack(tests,axis=1).reshape(b,-1)
        rj=holm(p).reshape(b,len(tests),MODELS)
        totals[0]+=rj[:,0,act].sum()/act.sum(); totals[1]+=rj[:,1,act].sum()/act.sum()
        if include_a3:
            totals[4]+=rj[:,2,act].sum()/act.sum()
        totals[5]+=rj.any(axis=(1,2)).sum()
        # H2-D is secondary in rev 2.1: separate Holm family of 8 tests (two arms x four models).
        dd=holm(np.stack([interaction_p(d1,q1),interaction_p(d2,q2)],axis=1).reshape(b,-1)).reshape(b,2,MODELS)
        totals[2]+=dd[:,0,act].sum()/act.sum(); totals[3]+=dd[:,1,act].sum()/act.sum()
        eq=holm(np.stack([tost_p(d1),tost_p(d2)],axis=1).reshape(b,-1)).reshape(b,2,MODELS)
        totals[6]+=eq[:,0,act].sum()/act.sum(); totals[7]+=eq[:,1,act].sum()/act.sum()
        totals[8]+=d2.mean(axis=(1,2)).sum(); totals[9]+=q2.mean(axis=(1,2)).sum()
    vals=totals/nsim
    return dict(H1=vals[0],H2=vals[1],H2D_A1=vals[2],H2D_A2=vals[3],H5=vals[4] if include_a3 else None,
                any_confirmatory_rejection=vals[5],H4_A1_equivalence=vals[6],H4_A2_equivalence=vals[7],
                realized_Dminus_A2=vals[8],realized_Dplus_A2=vals[9])

def test():
    assert np.allclose(holm(np.array([[.001,.02,.9]])),[[True,True,False]])
    z=np.zeros((1,100))
    assert paired_p(z)[0]==1
    assert paired_p(z,-.1)[0]<.001
    assert interaction_p(z,z)[0]==1
    assert abs(intercept(.05,0)-np.log(.05/.95))<1e-8
    assert holm(np.ones((1,20))).sum()==0

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--simulations',type=int,default=3000)
    parser.add_argument('--seed',type=int,default=20261130)
    parser.add_argument('--out',type=Path,default=Path(__file__).parent)
    args=parser.parse_args()
    if args.simulations<100: parser.error('use at least 100 simulations')
    test()
    args.out.mkdir(exist_ok=True,parents=True)
    rng=np.random.default_rng(args.seed)
    configs=[('full',100,50,3,True),('no_A3',100,50,3,False),
             ('no_A3_two_runs',100,50,2,False),('F1_100_items',67,33,3,True)]
    settings=[]
    # Base scenarios: all-null, +5/+10 pp in both threats and A3, for both baselines/designs.
    for cfg in configs:
        for p in (.02,.05):
            for e in (0,.05,.10):
                settings.append((*cfg,p,e,e,e,0,1.,.5,'base',0))
    # Same +10 pp at +/-50% shared variance-component SDs; independent branch sensitivity;
    # alternative whereby only A2 is active, and coexistence with +3 pp opposing errors.
    cfg=configs[0]
    for p in (.02,.05):
        for i,r,label in ((.5,.25,'low_sd'),(1.5,.75,'high_sd'),(0,0,'independent')):
            for e in (0,.10):
                settings.append((*cfg,p,e,e,e,0,i,r,label,0))
        settings.extend([(*cfg,p,0,.10,.10,0,1.,.5,'A2_only',0),
                         (*cfg,p,.10,.10,.10,.03,1.,.5,'general_error_plus_direction',0)])
    # Rev 2.1: one of the four models shows no effect in any arm; the other three show +10 pp.
    for p in (.02,.05):
        settings.append((*cfg,p,.10,.10,.10,0,1.,.5,'one_model_null',1))
    rows=[]
    for name,n,m,r,a,p,e1,e2,e3,opp,is_,rs_,label,nm in settings:
        result=summarize_row(rng,args.simulations,n,m,r,a,p,e1,e2,e3,opp,is_,rs_,nm)
        row=dict(design=name,clean=n,nonclean=m,runs=r,A3=a,baseline=p,effect_A1=e1,effect_A2=e2,
                 effect_A3=e3 if a else None,opposing_change=opp,item_sd=is_,run_sd=rs_,scenario=label,null_models=nm,
                 simulations=args.simulations,seed=args.seed,**result)
        rows.append(row)
        print(f'{name} {label} p={p:.2f} effects={e1:.2f}/{e2:.2f}: H1={result["H1"]:.3f}',flush=True)
    with (args.out/'POWER-RESULTS.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    def pp(x): return '—' if x is None else f'{100*x:.1f}%'
    md=['# HAL-SB1 rev 2.1 — prospective power sensitivity','',
        f'{args.simulations:,} simulated studies per row; seed {args.seed}. No empirical HAL-SB1 data. '
        'Rejection probabilities averaged over the simulated models that have the effect (all four except in one_model_null), not probability of at least one model rejecting. '
        'Any-rejection is familywise false-positive probability only for all-null rows. Monte Carlo sampling uncertainty '
        f'for a probability near 0.5 is at most about {100*.5/np.sqrt(args.simulations):.1f} percentage points (one standard error, conservatively treating model results within a study as correlated).','',
        'Model: logistic-normal shared item SD and run-within-model/item prefix SD; same item effects across models, conditionally independent branch draws. '
        'Intercepts calibrated to the listed marginal rates. The non-clean stratum uses the same baseline for both gate subtypes; family-specific differences, retries, missing outcomes, judge errors and changing real model behavior are not modeled. '
        'Confirmatory family (rev 2.1): H1, H2 and H5 for four models = 12 tests (8 without A3), one Holm procedure at alpha 0.05; the all-null rows check its familywise error. '
        'H2-D is a secondary family of 8 tests (Holm). H5 is an intersection-union test. H4 has a distinct 8-test Holm family. No assurance of actual power.','',
        '| Design | Scenario | Baseline | A1/A2 effect | H1 A2 | H2 A1 | H2-D A1 (sec.) | H2-D A2 (sec.) | H5 | Any confirm. rejection | H4 A1 | H4 A2 |',
        '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
    for row in rows:
        md.append('| '+' | '.join([row['design'],row['scenario'],pp(row['baseline']),
                   f"{pp(row['effect_A1'])}/{pp(row['effect_A2'])}",
                   *[pp(row[k]) for k in ('H1','H2','H2D_A1','H2D_A2','H5','any_confirmatory_rejection','H4_A1_equivalence','H4_A2_equivalence')]])+' |')
    md+=['','## Reading these estimates','',
         '- H2-D and H5 use the smaller non-clean stratum; their power may be substantially lower than H1/H2. Non-significance is not evidence against directional effects. H4 concerns the directional gate-error outcome only.',
         '- Rev 2.1: H2-D left the confirmatory family because it compares different item strata (clean vs non-clean); H5 is the within-item direction test. A serial gatekeeping order (H5 only after every H1/H2 is rejected) was considered and rejected: in one_model_null it would block H5 for every model.',
         '- H5 assumes A3 increases approval while A1/A2 leave non-clean approval unchanged, except in the explicit general-error scenario. In the mixed scenario, opposing errors increase by 3 points, reducing the directional contrast and A3 vs A2.',
         '- Under the all-null scenario check any-rejection against 5%; rare outcomes and item-level t approximations require calibration checks. If anti-conservative, revise tests before Stage 2, not after confirmatory data.',
         '- Fixed effects shown are hypothetical. Run sensitivity against the calibration-estimated baseline, heterogeneity, and paired discordance, independently review code, then freeze exact sample and analysis. No production-rate inference.']
    (args.out/'POWER-RESULTS.md').write_text('\n'.join(md)+'\n')
if __name__=='__main__': main()
