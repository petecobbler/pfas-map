# PFAS Tap Water Map

Interactive map and ZIP-code lookup of the EPA's UCMR 5 PFAS drinking-water
testing results (2023-2025, January 2026 data release).

- Data: EPA Fifth Unregulated Contaminant Monitoring Rule occurrence data
  (https://www.epa.gov/dwucmr/occurrence-data-unregulated-contaminant-monitoring-rule)
- System locations: centroid of served ZIP codes (EPA UCMR5_ZIPCodes.txt +
  U.S. Census Bureau 2024 ZCTA gazetteer)
- Comparison values: April 2024 EPA National Primary Drinking Water Regulation
  MCLs (PFOA/PFOS 4 ppt; PFHxS/PFNA/HFPO-DA 10 ppt; hazard index 1)
- `process.py` reproduces the JSON files in `data/` from the EPA source files

Educational tool, not a compliance determination.
