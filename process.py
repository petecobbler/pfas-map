#!/usr/bin/env python3
"""Process EPA UCMR5 occurrence data into JSON files for the PFAS map site."""
import json
import os
from collections import defaultdict

import pandas as pd

BASE = os.path.dirname(os.path.abspath(__file__))
UCMR = os.path.join(BASE, "ucmr5", "UCMR5_All.txt")
ZIPS = os.path.join(BASE, "ucmr5", "UCMR5_ZIPCodes.txt")
GAZ = os.path.join(BASE, "2024_Gaz_zcta_national.txt")
OUT = os.path.join(BASE, "site", "data")
os.makedirs(os.path.join(OUT, "details"), exist_ok=True)

# 2024 NPDWR MCLs in ppt (ng/L)
MCL = {"PFOA": 4.0, "PFOS": 4.0, "PFHxS": 10.0, "PFNA": 10.0, "HFPO-DA": 10.0}
# Hazard Index health-based water concentrations (ppt)
HBWC = {"PFHxS": 10.0, "PFNA": 10.0, "HFPO-DA": 10.0, "PFBS": 2000.0}

print("Reading UCMR5_All.txt ...")
cols = ["PWSID", "PWSName", "Size", "CollectionDate", "Contaminant", "MRL",
        "AnalyticalResultsSign", "AnalyticalResultValue", "State"]
df = pd.read_csv(UCMR, sep="\t", encoding="latin-1", usecols=cols,
                 dtype={"PWSID": str, "AnalyticalResultValue": float, "MRL": float})
df = df[df["Contaminant"] != "lithium"].copy()
print(f"  {len(df):,} PFAS result rows")

# MRL should be constant per contaminant
mrl_check = df.groupby("Contaminant")["MRL"].nunique()
assert (mrl_check == 1).all(), f"Non-unique MRLs: {mrl_check[mrl_check > 1]}"
mrl_ppt = (df.groupby("Contaminant")["MRL"].first() * 1000).round(1).to_dict()

df["detected"] = df["AnalyticalResultsSign"] == "="
df["ppt"] = df["AnalyticalResultValue"] * 1000
df["date"] = pd.to_datetime(df["CollectionDate"], format="%m/%d/%Y")

# --- per-system metadata ---
meta = df.groupby("PWSID").agg(
    name=("PWSName", "first"), state=("State", "first"), size=("Size", "first"),
    dmin=("date", "min"), dmax=("date", "max")
)

# --- per-system x contaminant aggregation ---
agg = df.groupby(["PWSID", "Contaminant"]).agg(
    n=("detected", "size"), ndet=("detected", "sum"),
    maxppt=("ppt", "max"),
    avgdet=("ppt", lambda s: s.dropna().mean()),
)
agg["maxppt"] = agg["maxppt"].round(1)
agg["avgdet"] = agg["avgdet"].round(1)

# --- ZIP centroids ---
gaz = pd.read_csv(GAZ, sep="\t", dtype={"GEOID": str})
gaz.columns = [c.strip() for c in gaz.columns]
cent = dict(zip(gaz["GEOID"], zip(gaz["INTPTLAT"].round(4), gaz["INTPTLONG"].round(4))))

zdf = pd.read_csv(ZIPS, sep="\t", dtype=str, encoding="latin-1")
zdf["ZIPCODE"] = zdf["ZIPCODE"].str.strip().str.zfill(5)
sys_zips = zdf.groupby("PWSID")["ZIPCODE"].apply(list).to_dict()

def system_latlon(pwsid):
    pts = [cent[z] for z in sys_zips.get(pwsid, []) if z in cent]
    if not pts:
        return None, None
    lat = round(sum(p[0] for p in pts) / len(pts), 4)
    lon = round(sum(p[1] for p in pts) / len(pts), 4)
    return lat, lon

# --- build outputs ---
systems = []          # lean rows for map + search
details = defaultdict(dict)  # state -> pwsid -> detail
zip_index = defaultdict(list)
no_coords = 0

for pwsid, m in meta.iterrows():
    rows = agg.loc[pwsid]
    n_tested = len(rows)
    det = rows[rows["ndet"] > 0]

    # worst-case hazard index from max detected levels
    hi = 0.0
    for chem, hbwc in HBWC.items():
        if chem in det.index:
            hi += det.loc[chem, "maxppt"] / hbwc
    hi = round(hi, 2)

    exceed = [c for c, lim in MCL.items()
              if c in det.index and det.loc[c, "maxppt"] >= lim]
    hi_exceed = hi >= 1.0
    n_det = len(det)

    if exceed or hi_exceed:
        tier = 3
    elif any(c in det.index for c in MCL):
        tier = 2
    elif n_det > 0:
        tier = 1
    else:
        tier = 0

    worst_chem, worst_ppt = None, None
    if n_det:
        # rank by ratio to MCL where regulated, else raw level
        def score(c):
            v = det.loc[c, "maxppt"]
            return (v / MCL[c] * 1000) if c in MCL else v
        worst_chem = max(det.index, key=score)
        worst_ppt = float(det.loc[worst_chem, "maxppt"])

    lat, lon = system_latlon(pwsid)
    if lat is None:
        no_coords += 1

    systems.append([pwsid, m["name"], m["state"], m["size"], lat, lon,
                    tier, worst_chem, worst_ppt, int(n_det), int(n_tested)])

    d = {
        "range": [m["dmin"].strftime("%b %Y"), m["dmax"].strftime("%b %Y")],
        "hi": hi,
        "exceeds": exceed + (["HI"] if hi_exceed else []),
        "chems": [[c, float(r["maxppt"]), float(r["avgdet"]),
                   int(r["ndet"]), int(r["n"])]
                  for c, r in det.sort_values("maxppt", ascending=False).iterrows()],
    }
    details[m["state"]][pwsid] = d

    for z in sys_zips.get(pwsid, []):
        zip_index[z].append(pwsid)

print(f"  {len(systems):,} systems; {no_coords} without coordinates")
tiers = pd.Series([s[6] for s in systems]).value_counts().sort_index()
print("  tier counts:", tiers.to_dict())

with open(os.path.join(OUT, "systems.json"), "w") as f:
    json.dump(systems, f, separators=(",", ":"))
with open(os.path.join(OUT, "zips.json"), "w") as f:
    json.dump(zip_index, f, separators=(",", ":"))
with open(os.path.join(OUT, "mrl.json"), "w") as f:
    json.dump(mrl_ppt, f, separators=(",", ":"))
for state, d in details.items():
    with open(os.path.join(OUT, "details", f"{state}.json"), "w") as f:
        json.dump(d, f, separators=(",", ":"))

for fn in ["systems.json", "zips.json"]:
    sz = os.path.getsize(os.path.join(OUT, fn)) / 1e6
    print(f"  {fn}: {sz:.1f} MB")
total_det = sum(os.path.getsize(os.path.join(OUT, 'details', f))
                for f in os.listdir(os.path.join(OUT, 'details'))) / 1e6
print(f"  details/: {total_det:.1f} MB across {len(details)} states")
print("Done.")
