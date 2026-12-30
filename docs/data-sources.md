# Data sources

The pipeline downloads these from their publishers. No data is stored in this repository. Years used are set in `config.json` or in each plugin.

| Data | Publisher and link | Terms |
|---|---|---|
| Home values, incomes, education, ages, property tax, homes by decade built | U.S. Census Bureau, [American Community Survey 5-year estimates](https://www.census.gov/programs-surveys/acs) | Public domain. The API's terms ask for a notice to be shown prominently, so it stays in the map page's footer (`noticeOnMap`). |
| School district and county boundaries | U.S. Census Bureau, [TIGER/Line](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html) | Public domain |
| New homes authorized | U.S. Census Bureau, [Building Permits Survey](https://www.census.gov/construction/bps/) | Public domain |
| Jobs, and where people live by block | U.S. Census Bureau, [LODES](https://lehd.ces.census.gov/data/) | Released for public use |
| Consumer prices | U.S. Bureau of Labor Statistics, [CPI-U](https://www.bls.gov/cpi/) | Public domain |
| Income on tax returns by zip code | Internal Revenue Service, [Statistics of Income](https://www.irs.gov/statistics/soi-tax-stats-individual-income-tax-statistics-zip-code-data-soi) | Public domain |
| Stores that take SNAP | U.S. Department of Agriculture, [SNAP retailer data](https://www.fna.usda.gov/snap/retailer-locator/data) | Released for public use |
| Public libraries | Institute of Museum and Library Services, [Public Libraries Survey](https://www.imls.gov/research-evaluation/surveys/public-libraries-survey-pls) | Released for public use |
| Construction stormwater permits | U.S. Environmental Protection Agency, [ICIS-NPDES](https://echo.epa.gov/tools/data-downloads/icis-npdes-download-summary) | Public domain under the [EPA data license](https://edg.epa.gov/EPA_Data_License.html) |
| Pennsylvania test scores | Pennsylvania Department of Education, [assessment reporting](https://www.pa.gov/agencies/education/data-and-reporting/assessment-reporting) | Copyright Commonwealth of Pennsylvania |
| Ohio test scores | Ohio Department of Education and Workforce, [School Report Cards](https://reportcard.education.ohio.gov/download), "District Achievement Ratings" | [Not to be sold or otherwise distributed for profit](https://education.ohio.gov/Miscellaneous/Privacy) |
| Ohio graduation, growth, college-going, advanced courses, teachers, absence and enrollment | Ohio Department of Education and Workforce, [School Report Cards](https://reportcard.education.ohio.gov/download), district files | [Not to be sold or otherwise distributed for profit](https://education.ohio.gov/Miscellaneous/Privacy) |
| Ohio construction stormwater permits | Ohio EPA, Division of Surface Water, [NPDES permit map](https://geo.epa.ohio.gov/arcgis/rest/services/SurfaceWater/NPDES/MapServer) | Free to use with credit to Ohio EPA, Division of Surface Water |
| West Virginia test scores, graduation rates and enrollment | West Virginia Department of Education, [ZoomWV](https://zoomwv.k12.wv.us/Dashboard/dashboard/7301), spreadsheets under "Links" | [Non-commercial use](https://wvde.us/terms-of-use), keeping copyright notices |
| New Jersey test scores | New Jersey Department of Education, [2025-26 assessment results](https://www.nj.gov/education/assessment/results/reports/2526/index.shtml) | [Free to view, copy or distribute](https://www.nj.gov/nj/legal.shtml) unless a page says otherwise |
| Graduation rates | Pennsylvania Department of Education, [high school graduation](https://www.pa.gov/agencies/education/data-and-reporting/high-school-graduation) | Copyright Commonwealth of Pennsylvania |
| Teacher pay, experience and turnover | Pennsylvania Department of Education, [professional and support personnel](https://www.pa.gov/agencies/education/data-and-reporting/school-staff/professional-and-support-personnel) | Copyright Commonwealth of Pennsylvania |
| Student growth, college-going and advanced courses | Pennsylvania Department of Education, [Future Ready PA Index](https://futurereadypa.org/Home/DataFiles) | Copyright Commonwealth of Pennsylvania |
| Enrollment | Pennsylvania Department of Education, [enrollment](https://www.pa.gov/agencies/education/data-and-reporting/enrollment) | Copyright Commonwealth of Pennsylvania |
| District ID numbers | National Center for Education Statistics, through the Urban Institute's [Education Data Portal](https://educationdata.urban.org/) | [ODC-By](https://opendatacommons.org/licenses/by/); credit required |

The street map comes from [OpenFreeMap](https://openfreemap.org/), with data from OpenStreetMap.

## Good to know
- Published margins of error are at 90% confidence.
- Pennsylvania's test files for 2016 and 2021-2024 leave out many high school students, so those years aren't used. No state tests were given in 2020.
- Ohio's report card files have to be saved by hand, because the page makes a new link for each visit. The pipeline says which file to save and where. The score files have no student counts, so every test weighs the same. Grade 8 math is left out, because strong students take the algebra test instead.
- Ohio has no building permit figures here, because many of its counties report all their townships as one total. The EPA has no construction permits from Ohio either, so its dots come from the state's own map.
- Ohio marks nine districts whose 2026 test results are under review or were thrown out at some schools: Bellaire, Cincinnati, Cleveland, Columbus, Dawson-Bryant, Indian Creek, Newark, Newton Falls and Steubenville.
- Ohio's growth score, college-going, AP and college-credit measures aren't defined the way Pennsylvania's are, so don't compare them between states. Teacher turnover by district isn't published.
- Ohio's teacher experience is left out for Cincinnati, Minerva and Jefferson Township (Montgomery County), where the reported averages can't be right.
- Ohio construction permits are renewed under the same number with a new letter. Each project is dated by its first permit. The map also lists contact people and phone numbers, which the pipeline never requests.
- Michigan hasn't published recent jobs by workplace, so jobs there aren't counted for Ohio districts near the line.
- Each West Virginia county is one school district, so a figure is an average over a whole county. The state's tests began in 2018, and its score files have no count of students by grade, so every test weighs the same. Its high school test is the SAT. A small county's result can swing 20 points in a year, so that figure averages the latest three years, unlike Pennsylvania's and Ohio's.
- West Virginia has no building permit figures or housing project dots here. Permits haven't been checked for complete reporting, and the EPA has too few construction permits from the state.
- Tax return incomes are missing for Logan, McDowell and Wyoming counties, because too many of their homes are in zip codes the IRS leaves out.
- New Jersey has separate elementary districts, each inside one regional high school district. Each elementary district is a place on the map, and the regional district's results fill in the grades it doesn't teach. New Jersey uses 2025 boundaries, because Highlands and Atlantic Highlands have merged.
- The Census reports a median property tax bill above $10,000 only as "over $10,000", which covers almost half of New Jersey's districts. So New Jersey shows the average bill: total taxes paid (B25090) over owner-occupied homes. Its monthly cost uses the median where there is one, and the average elsewhere. Where the median is known, the average is typically within about 6% of it. In the other states only a handful of districts reach the limit, and they still use the median.
- The Census also stops at $2,000,000 for a median home value ($1,000,000 before 2015) and $250,000 for a median income. The page shows such a value as "Over" the limit and a monthly cost built from one as "At least", and gives no change over time where either end is over a limit.
- New Jersey hides 11th grade results for many of its highest-scoring districts, so its high school figure is 9th grade English. Its tests changed in 2026, so earlier years aren't used. Some towns pay a neighboring district to teach their older students, and those get that district's result. The list, in `sending/new-jersey.json`, was checked by hand against each district's 2025 [audited annual report](https://www.nj.gov/education/finance/fp/acfr/), district websites and state reports. Seven towns that split their students between high schools, and two whose high school couldn't be confirmed, have no high school figure.
- Likely housing projects are picked from permits by name alone, so many are missing. The pipeline leaves out projects that look like one household's home, replaces names that might be a private person's with a plain label, drops house numbers unless the project is clearly shared housing, and never keeps permit holders' names.
- Pennsylvania also publishes files that name individual teachers. The pipeline doesn't use them.
