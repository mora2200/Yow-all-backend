# Seed Assets

Drop local demo images here so `npm run seed:demo` can reference them as
`/seed-assets/...` URLs (served statically by the API, including on Railway).

## Suggested layout

```
seed-assets/
  categories/   # category imageUrl + backgroundImage
  products/     # product media thumbnails
  banners/      # banner imageUrl / images[]
```

Supported extensions: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`

If a folder is empty (or missing), the seed script falls back to placeholder
image URLs and continues without failing.
