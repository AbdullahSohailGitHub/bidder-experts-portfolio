# Blog and country pages

`blog/*.html` and `locations/*.html` are built from the text in `posts.py` and `countries.py`.
To add or edit an article, change `posts.py`, then from this folder run:

    python3 gen_pages.py ../..

and add any new page to `sitemap.xml`. (The `scripts` folder is not deployed.)
