# J27 Research submission analysis

December 8, 2026 · Production Dataverse reads around 8:43 a.m. Pacific.

**510 real proposals from 219 institutions.** The December 7 cohort totals are unchanged. Automated AI review advanced from 347 completions to 507. No real proposal remains in an active or waiting stage. Three failed. The data establish the morning outcome, not an exact overnight finish time.

## Resume on another machine

Open **J27 Research submissions** in the same account’s personal Spaces drive, or follow the [editable presentation](page://page_c480907803c48191a90775555add1898). The December 8 edition has 11 slides. Slide 11 compares D26 and J27 by institution and proposal. Continue editing that saved Page to keep one working copy across machines.

This handoff preserves the aggregate tables and rationale themes. The detailed report, institution roster and request snapshot are local to the originating checkout under `outputs/j27-submission-report/2026-12-08/`. To refresh the cohort or reconstruct the detailed files, use the [read-only Dataverse analysis brief](J27_MORNING_REANALYSIS_PROMPT_2026-12-08.md). Use a new dated directory for a later snapshot and retain these December 8 denominators for comparison.

## Intake reconciliation

564 opportunity tracking rows included 520 distinct requests with confirmation emails and submit timestamps, all linked to June 2027. Ten were flagged intake tests. Five confirmed submissions showed In Progress. The total-submissions rollup read zero even on confirmed records, so the cohort uses confirmation evidence. Of the remaining 44 tracking rows, 43 had no linked request and one had a verification error. No replacement link was established. Of 624 June 2027 request records, 104 lacked a confirmed submission on this opportunity, including 13 Factory clones, one other flagged test and 90 records without a test flag.

| Intake stage | Project description present | Project description absent |
|---|---:|---:|
| AI Review done | 507 | 0 |
| Failed | 0 | 3 |

Coordinator acceptance was marked Yes on 276 requests. Staff-version completion was marked Yes on 277.

## Applicant institutions

| Keck region | Institutions | Proposals | Institutions with 1 proposal | With 2 | With 3 |
|---|---:|---:|---:|---:|---:|
| East | 136 | 321 | 29 | 29 | 78 |
| West | 83 | 189 | 24 | 12 | 47 |

### D26 versus J27 East/West balance

| Applicant region | D26 institutions | J27 institutions | D26 proposals | J27 proposals |
|---|---:|---:|---:|---:|
| East | 77 (57.9%) | 136 (62.1%) | 119 (59.5%) | 321 (62.9%) |
| West | 55 (41.4%) | 83 (37.9%) | 80 (40.0%) | 189 (37.1%) |
| Unassigned | 1 (0.8%) | 0 (0.0%) | 1 (0.5%) | 0 (0.0%) |
| Total | 133 | 219 | 200 | 510 |

East’s share rose by **4.2 percentage points among institutions** and **3.4 points among proposals**. Both regions had more participating institutions and more proposals in J27.

D26 includes December 2026 Research records classified as requests, excluding nine flagged tests. J27 includes confirmed real Research submissions. Each applicant account counts once per cycle. Shares use the full cycle total for each measure, including the one D26 account with no Keck region recorded.

## Carnegie research designations

Each institution counts once under its submitting account. The proposal columns count all J27 requests from those accounts. The last three columns group institutions by the number of proposals they submitted.

| 2025 designation | Institutions | Proposals | East institutions | East proposals | West institutions | West proposals | 1 proposal | 2 proposals | 3 proposals |
|---|---|---|---|---|---|---|---|---|---|
| R1 | 147 | 371 | 94 | 236 | 53 | 135 | 23 | 24 | 100 |
| R2 | 21 | 43 | 13 | 29 | 8 | 14 | 6 | 8 | 7 |
| Research Colleges and Universities | 5 | 11 | 1 | 3 | 4 | 8 | 1 | 2 | 2 |
| Listed without a research designation | 2 | 4 | 1 | 1 | 1 | 3 | 1 | 0 | 1 |
| No direct match | 44 | 81 | 27 | 52 | 17 | 29 | 22 | 7 | 15 |
| Total | 219 | 510 | 136 | 321 | 83 | 189 | 53 | 41 | 125 |

## Applicants without a direct Carnegie match

| Submitting organization type | Institutions | Proposals |
|---|---|---|
| Hospitals, health systems and academic medical centers | 16 | 34 |
| Cancer treatment and research centers | 5 | 14 |
| Independent research institutes and laboratories | 15 | 24 |
| Research centers and foundations serving a health or public system | 5 | 6 |
| Museums, botanical gardens and zoological societies | 3 | 3 |
| Total | 44 | 81 |

## First recorded funding requests

| History before earliest J27 submission | All institutions | All proposals | No direct match institutions | No direct match proposals |
|---|---|---|---|---|
| New to Foundation | 9 | 15 | 4 | 6 |
| New to Research only | 5 | 6 | 1 | 1 |
| Returning Research | 205 | 489 | 39 | 74 |
| Total | 219 | 510 | 44 | 81 |

History uses paginated Production Dataverse funding requests dated before each account’s earliest J27 submission. The comparison uses date received, then submit date, then record creation as fallbacks. All cohort request IDs are excluded. Declines, withdrawals and directed funding requests count. Concepts, visits, calls, reviewer records, honoraria and flagged tests are excluded. Research includes the Research grant program and the historical Medical Research and Science and Engineering Research programs. “New” describes the available Foundation records.

Sources include Production Dataverse and the [official 2025 Carnegie public data file](https://carnegieclassifications.acenet.edu/wp-content/uploads/2025/04/2025-Public-Data-File.xlsx).

## Primary scientific areas

Power Automate’s step 3 AI review assigns the primary discipline with `intake.keywords`. The stored results identify version 5 on 498 requests and version 4 on eight. Each proposal counts once under the original AI primary discipline and its broader group. Runner-up and secondary terms are excluded. The request lookup stores the current primary discipline and can change during coordinator review. [Intake flow map](../POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md#keyword-table-wmkf_programlevel3)

Read from Production on December 08 at 08:50 AM Pacific. 506 of 510 had a primary assignment across 11 groups and 67 group–discipline combinations. Three failed intake and one completed AI review without a discipline. Among assigned proposals, 0 current lookup IDs differed from the original AI choice and 0 current lookups were empty.

| AI primary group | Proposals | Share of 510 | East | West |
|---|---:|---:|---:|---:|
| Physics | 91 | 17.8% | 55 | 36 |
| Molecular and Cellular Biology | 88 | 17.3% | 51 | 37 |
| Organismal and Evolutionary Biology | 64 | 12.5% | 30 | 34 |
| Chemistry | 57 | 11.2% | 39 | 18 |
| Microbiology and Immunology | 53 | 10.4% | 38 | 15 |
| Neuroscience | 50 | 9.8% | 36 | 14 |
| Biophysics, Systems, and Computational Biology | 37 | 7.3% | 27 | 10 |
| Engineering | 25 | 4.9% | 14 | 11 |
| Earth and Environmental Sciences | 23 | 4.5% | 16 | 7 |
| Astronomy and Planetary Science | 11 | 2.2% | 7 | 4 |
| Mathematics, Statistics, and Computation | 7 | 1.4% | 5 | 2 |
| Unassigned | 4 | 0.8% | 3 | 1 |
| **Total** | **510** | **100%** | **321** | **189** |

Physics and Molecular and Cellular Biology together accounted for 179 proposals (35.1% of the cohort). Organismal and Evolutionary Biology accounted for 18.0% of West proposals (34 of 189) and 9.3% of East proposals (30 of 321). These percentages describe the submitted portfolio.

### Primary disciplines within each group

| Group | Primary discipline | Proposals |
|---|---|---:|
| Physics | Condensed Matter Physics | 34 |
| Physics | Optics and Photonics | 13 |
| Physics | Soft Matter and Statistical Physics | 13 |
| Physics | Atomic, Molecular, and Optical Physics | 12 |
| Physics | Particle and Nuclear Physics | 6 |
| Physics | Quantum Information Science | 6 |
| Physics | Plasma Physics | 3 |
| Physics | Fluid Dynamics | 2 |
| Physics | Gravitation and Cosmology | 1 |
| Physics | Nanoscience and Nanotechnology | 1 |
| Molecular and Cellular Biology | Cell Biology | 35 |
| Molecular and Cellular Biology | Biochemistry | 15 |
| Molecular and Cellular Biology | Molecular Biology | 11 |
| Molecular and Cellular Biology | Epigenetics | 9 |
| Molecular and Cellular Biology | Genetics | 8 |
| Molecular and Cellular Biology | Genomics | 6 |
| Molecular and Cellular Biology | Structural Biology | 4 |
| Organismal and Evolutionary Biology | Evolutionary Biology | 20 |
| Organismal and Evolutionary Biology | Physiology | 13 |
| Organismal and Evolutionary Biology | Developmental Biology | 11 |
| Organismal and Evolutionary Biology | Ecology | 7 |
| Organismal and Evolutionary Biology | Stem Cell and Regenerative Biology | 6 |
| Organismal and Evolutionary Biology | Plant Biology | 5 |
| Organismal and Evolutionary Biology | Toxicology | 2 |
| Chemistry | Physical Chemistry | 21 |
| Chemistry | Chemical Biology | 12 |
| Chemistry | Materials Chemistry | 11 |
| Chemistry | Inorganic and Organometallic Chemistry | 4 |
| Chemistry | Analytical Chemistry | 3 |
| Chemistry | Organic Chemistry | 3 |
| Chemistry | Theoretical and Computational Chemistry | 3 |
| Microbiology and Immunology | Immunology | 26 |
| Microbiology and Immunology | Microbiology | 20 |
| Microbiology and Immunology | Virology | 7 |
| Neuroscience | Systems and Circuit Neuroscience | 28 |
| Neuroscience | Molecular and Cellular Neuroscience | 9 |
| Neuroscience | Cognitive and Behavioral Neuroscience | 7 |
| Neuroscience | Developmental Neuroscience | 5 |
| Neuroscience | Computational Neuroscience | 1 |
| Biophysics, Systems, and Computational Biology | Biophysics | 10 |
| Biophysics, Systems, and Computational Biology | Mechanobiology and Biomechanics | 8 |
| Biophysics, Systems, and Computational Biology | Synthetic Biology | 7 |
| Biophysics, Systems, and Computational Biology | Protein Design and Engineering | 6 |
| Biophysics, Systems, and Computational Biology | Computational Biology and Bioinformatics | 3 |
| Biophysics, Systems, and Computational Biology | Systems Biology | 3 |
| Engineering | Materials Science and Engineering | 10 |
| Engineering | Bioengineering and Biomedical Engineering | 4 |
| Engineering | Mechanical Engineering | 4 |
| Engineering | Civil and Environmental Engineering | 2 |
| Engineering | Robotics and Autonomous Systems | 2 |
| Engineering | Aerospace Engineering | 1 |
| Engineering | Chemical Engineering | 1 |
| Engineering | Electrical and Computer Engineering | 1 |
| Earth and Environmental Sciences | Glaciology and Cryospheric Science | 4 |
| Earth and Environmental Sciences | Atmospheric and Climate Science | 3 |
| Earth and Environmental Sciences | Environmental Science | 3 |
| Earth and Environmental Sciences | Geochemistry | 3 |
| Earth and Environmental Sciences | Geology and Geophysics | 3 |
| Earth and Environmental Sciences | Ocean Sciences | 3 |
| Earth and Environmental Sciences | Paleobiology | 3 |
| Earth and Environmental Sciences | Paleoclimatology | 1 |
| Astronomy and Planetary Science | Astronomy and Astrophysics | 8 |
| Astronomy and Planetary Science | Planetary Science | 2 |
| Astronomy and Planetary Science | Astrobiology | 1 |
| Mathematics, Statistics, and Computation | Complex Systems and Network Science | 5 |
| Mathematics, Statistics, and Computation | Applied Mathematics | 1 |
| Mathematics, Statistics, and Computation | Computer Science | 1 |

## AI Fit assessment

The intake AI rated 413 of 510 real J27 proposals as Fit (81.0%). The two proposals with no assessment had failed all AI intake tasks.

| Recorded choice | Proposals | Share of all 510 |
|---|---:|---:|
| Fit | 413 | 81.0% |
| Unclear | 86 | 16.9% |
| Not a Fit | 9 | 1.8% |
| No assessment recorded | 2 | 0.4% |

### Why nine proposals received Not a Fit

All nine rationales described a tool, platform, or practical application as the main outcome and identified a missing or deferred basic-science question. Eight explicitly described the work as too applied. The ninth emphasized that building methods and protocols would leave the scientific questions to future users. For example, the AI found clear performance measures for a battery-warning device and a robot controller, but could not identify what either project would establish about the underlying science.

### Why 86 proposals received Unclear

The AI generally identified a basic-science question, then pointed to aims, milestones, or proposed uses that made its importance to the project uncertain. One gravimetry proposal paired a fundamental physics question with plans to build a field instrument and survey Yellowstone.

| Theme identified in the AI rationale | Proposals | Share of 86 |
|---|---:|---:|
| Tool development or technical milestones dominated the aims | 60 | 70% |
| A practical application competed with the discovery goal | 47 | 55% |
| The advance beyond the team’s prior work was uncertain | 24 | 28% |
| Current or pending support appeared related | 6 | 7% |

The themes come from a review of the stored rationale text. A proposal can appear in several rows. Possible funding overlap reflects the AI’s concern and requires independent verification. In one case the AI reported that the narrative, aims, and approach were missing, leaving too little material to judge fit.

Source fields are `wmkf_ai_fitassessment` and `wmkf_ai_fitrationale` on the Production Dataverse request. All 95 proposals rated Not a Fit or Unclear had a recorded rationale. [Intake flow map](../POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md)
