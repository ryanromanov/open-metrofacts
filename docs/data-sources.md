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
| State test scores | Pennsylvania Department of Education, [assessment reporting](https://www.pa.gov/agencies/education/data-and-reporting/assessment-reporting) | Copyright Commonwealth of Pennsylvania |
| Graduation rates | Pennsylvania Department of Education, [high school graduation](https://www.pa.gov/agencies/education/data-and-reporting/high-school-graduation) | Copyright Commonwealth of Pennsylvania |
| Teacher pay, experience and turnover | Pennsylvania Department of Education, [professional and support personnel](https://www.pa.gov/agencies/education/data-and-reporting/school-staff/professional-and-support-personnel) | Copyright Commonwealth of Pennsylvania |
| Student growth, college-going and advanced courses | Pennsylvania Department of Education, [Future Ready PA Index](https://futurereadypa.org/Home/DataFiles) | Copyright Commonwealth of Pennsylvania |
| Enrollment | Pennsylvania Department of Education, [enrollment](https://www.pa.gov/agencies/education/data-and-reporting/enrollment) | Copyright Commonwealth of Pennsylvania |
| District ID numbers | National Center for Education Statistics, through the Urban Institute's [Education Data Portal](https://educationdata.urban.org/) | [ODC-By](https://opendatacommons.org/licenses/by/); credit required |

The street map comes from [OpenFreeMap](https://openfreemap.org/), with data from OpenStreetMap.

## Good to know
- Published margins of error are at 90% confidence.
- State test files for 2016 and 2021-2024 leave out many high school students, so those years aren't used. No state tests were given in 2020.
- Likely housing projects are picked from permits by name alone, so many are missing. The pipeline leaves out projects that look like one household's home, replaces names that might be a private person's with a plain label, drops house numbers unless the project is clearly shared housing, and never keeps permit holders' names.
- The state also publishes files that name individual teachers. The pipeline doesn't use them.
