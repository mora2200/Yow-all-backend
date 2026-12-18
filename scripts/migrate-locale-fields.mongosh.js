// Split bilingual "en | ar" fields into nameEn/nameAr (and descriptions).
// Run against Railway via: railway connect MongoDB < scripts/migrate-locale-fields.mongosh.js

function splitLocale(value) {
  if (value == null) return { en: '', ar: '' };
  const text = String(value).trim();
  if (!text) return { en: '', ar: '' };
  const idx = text.indexOf('|');
  if (idx === -1) return { en: text, ar: text };
  return {
    en: text.slice(0, idx).trim(),
    ar: text.slice(idx + 1).trim(),
  };
}

use('test');

const categoryResult = { matched: 0, modified: 0 };
db.categories.find().forEach((doc) => {
  categoryResult.matched += 1;
  const fromName = splitLocale(doc.name);
  const nameEn = (doc.nameEn && String(doc.nameEn).trim()) || fromName.en;
  const nameAr = (doc.nameAr && String(doc.nameAr).trim()) || fromName.ar;
  const res = db.categories.updateOne(
    { _id: doc._id },
    { $set: { name: nameEn, nameEn, nameAr } },
  );
  categoryResult.modified += res.modifiedCount;
});

const productResult = { matched: 0, modified: 0 };
db.products.find().forEach((doc) => {
  productResult.matched += 1;
  const fromName = splitLocale(doc.name);
  const fromDesc = splitLocale(doc.description);
  const nameEn = (doc.nameEn && String(doc.nameEn).trim()) || fromName.en;
  const nameAr = (doc.nameAr && String(doc.nameAr).trim()) || fromName.ar;
  const descriptionEn =
    (doc.descriptionEn && String(doc.descriptionEn).trim()) || fromDesc.en;
  const descriptionAr =
    (doc.descriptionAr && String(doc.descriptionAr).trim()) || fromDesc.ar;
  const res = db.products.updateOne(
    { _id: doc._id },
    {
      $set: {
        name: nameEn,
        nameEn,
        nameAr,
        description: descriptionEn,
        descriptionEn,
        descriptionAr,
      },
    },
  );
  productResult.modified += res.modifiedCount;
});

printjson({ categories: categoryResult, products: productResult });
print('sample category:');
printjson(
  db.categories.findOne({}, { name: 1, nameEn: 1, nameAr: 1 }),
);
print('sample product:');
printjson(
  db.products.findOne(
    {},
    {
      name: 1,
      nameEn: 1,
      nameAr: 1,
      description: 1,
      descriptionEn: 1,
      descriptionAr: 1,
    },
  ),
);
