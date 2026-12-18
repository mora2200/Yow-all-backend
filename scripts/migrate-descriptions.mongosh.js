function splitDesc(value) {
  if (value == null) return { en: '', ar: '' };
  const text = String(value).trim();
  if (!text) return { en: '', ar: '' };
  const pipe = text.indexOf('|');
  if (pipe !== -1) {
    return {
      en: text.slice(0, pipe).trim(),
      ar: text.slice(pipe + 1).trim(),
    };
  }
  const slash = text.indexOf(' / ');
  if (slash !== -1) {
    return {
      en: text.slice(0, slash).trim(),
      ar: text.slice(slash + 3).trim(),
    };
  }
  return { en: text, ar: text };
}

use('test');

let modified = 0;
db.products.find().forEach((doc) => {
  const source =
    doc.descriptionEn && String(doc.descriptionEn).includes(' / ')
      ? doc.descriptionEn
      : doc.description;
  const parts = splitDesc(source);
  const res = db.products.updateOne(
    { _id: doc._id },
    {
      $set: {
        description: parts.en,
        descriptionEn: parts.en,
        descriptionAr: parts.ar,
      },
    },
  );
  modified += res.modifiedCount;
});

printjson({ productsModified: modified });
printjson(
  db.products.findOne(
    {},
    { description: 1, descriptionEn: 1, descriptionAr: 1, nameEn: 1, nameAr: 1 },
  ),
);
