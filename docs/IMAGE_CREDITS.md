# Image credits

All photographs in `public/images/` were downloaded from [Unsplash](https://unsplash.com) and are used under the
[Unsplash License](https://unsplash.com/license) (free to use, no permission needed; attribution appreciated).
They are stored locally so the app works offline and makes no third-party requests at runtime.

Restaurants in this demo are fictional; photos are illustrative and do not depict real venues.

| File | Unsplash photo ID | Source URL |
| --- | --- | --- |
| hero-dining.jpg | 1414235077428-338989a2e8c0 | https://images.unsplash.com/photo-1414235077428-338989a2e8c0 |
| interior-warm.jpg | 1555396273-367ea4eb4db5 | https://images.unsplash.com/photo-1555396273-367ea4eb4db5 |
| interior-bar.jpg | 1514933651103-005eec06c04b | https://images.unsplash.com/photo-1514933651103-005eec06c04b |
| interior-modern.jpg | 1517248135467-4c7edcad34c4 | https://images.unsplash.com/photo-1517248135467-4c7edcad34c4 |
| interior-terrace.jpg | 1559339352-11d035aa65de | https://images.unsplash.com/photo-1559339352-11d035aa65de |
| r-malabar.jpg | 1585937421612-70a008356fbe | https://images.unsplash.com/photo-1585937421612-70a008356fbe |
| r-coastal.jpg | 1559847844-5315695dadae | https://images.unsplash.com/photo-1559847844-5315695dadae |
| r-greenleaf.jpg | 1668236543090-82eba5ee5976 | https://images.unsplash.com/photo-1668236543090-82eba5ee5976 |
| r-dragon.jpg | 1525755662778-989d0524087e | https://images.unsplash.com/photo-1525755662778-989d0524087e |
| r-trattoria.jpg | 1574071318508-1cdbab80d002 | https://images.unsplash.com/photo-1574071318508-1cdbab80d002 |
| r-bean.jpg | 1501339847302-ac426a4a7cbb | https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb |
| r-biryani.jpg | 1631515243349-e0cb75fb8d3a | https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a |
| c-kerala.jpg | 1567337710282-00832b415979 | https://images.unsplash.com/photo-1567337710282-00832b415979 |
| c-south-indian.jpg | 1630383249896-424e482df921 | https://images.unsplash.com/photo-1630383249896-424e482df921 |
| c-north-indian.jpg | 1601050690597-df0568f70950 | https://images.unsplash.com/photo-1601050690597-df0568f70950 |
| c-seafood.jpg | 1615141982883-c7ad0e69fd62 | https://images.unsplash.com/photo-1615141982883-c7ad0e69fd62 |
| c-chinese.jpg | 1589302168068-964664d93dc0 | https://images.unsplash.com/photo-1589302168068-964664d93dc0 |
| c-italian.jpg | 1565299624946-b28f40a0ae38 | https://images.unsplash.com/photo-1565299624946-b28f40a0ae38 |
| c-cafe.jpg | 1495474472287-4d71bcdd2085 | https://images.unsplash.com/photo-1495474472287-4d71bcdd2085 |
| c-desserts.jpg | 1565958011703-44f9829ba187 | https://images.unsplash.com/photo-1565958011703-44f9829ba187 |
| c-continental.jpg | 1551183053-bf91a1d81141 | https://images.unsplash.com/photo-1551183053-bf91a1d81141 |
| food-spread.jpg | 1504674900247-0877df9cc836 | https://images.unsplash.com/photo-1504674900247-0877df9cc836 |
| food-bowl.jpg | 1546069901-ba9599a7e63c | https://images.unsplash.com/photo-1546069901-ba9599a7e63c |

## Home hero tabletop (derived)

`public/images/hero/table.webp`, `table-960.webp` and the `dish-*.webp` cut-outs are composited by
`scripts/build-hero-table.py` from the local photos above (`c-kerala`, `r-biryani`, `r-coastal`,
`food-spread`, `c-italian`, `c-continental`, `food-bowl`, `c-desserts`, `c-cafe`): circular crops of each dish
on drawn plates over a drawn slate table. Same Unsplash licence as the source photos; no new downloads.
Rebuild with `python scripts/build-hero-table.py` and copy the printed boxes into `src/lib/hero-content.ts`.
