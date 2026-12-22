-- Arabic for the sample shops. Only UPDATEs, so the demo reset can run it again.
UPDATE shops SET name_ar = v.name_ar, area_ar = v.area_ar, address_ar = v.address_ar, hours_ar = v.hours_ar
  FROM (VALUES
    ('Salon El Ostaz', 'صالون الأستاذ', 'مدينة نصر', '١٤ شارع عباس العقاد', 'من ١٢ الضهر لـ ١٢ بالليل'),
    ('Gentlemen''s Corner', 'جنتلمنز كورنر', 'المعادي', 'شارع ٩، جنب المترو', 'من ١ الضهر لـ ١ بالليل'),
    ('Kasr El Shaar', 'قصر الشعر', 'مصر الجديدة', 'شارع بغداد، الكوربة', 'من ١١ الصبح لـ ١١ بالليل')
  ) AS v(name, name_ar, area_ar, address_ar, hours_ar)
 WHERE shops.name = v.name;
UPDATE barbers SET name_ar = v.name_ar, specialty_ar = v.specialty_ar
  FROM (VALUES
    ('Hassan Fouad', 'حسن فؤاد', 'سكين فيد'),
    ('Sherif Adel', 'شريف عادل', 'قص كلاسيك بالمقص'),
    ('Mido Saber', 'ميدو صابر', 'تحديد دقن'),
    ('Ramy Lotfy', 'رامي لطفي', 'قصات تكستشر'),
    ('Am Sayed', 'عم سيد', 'حلاقة دقن بالفوطة السخنة'),
    ('Karim Hosny', 'كريم حسني', 'قص أطفال'),
    ('Youssef Nader', 'يوسف نادر', 'سكين فيد')
  ) AS v(name, name_ar, specialty_ar)
 WHERE barbers.name = v.name;
UPDATE services SET name_ar = v.name_ar
  FROM (VALUES ('Haircut', 'قص شعر'), ('Beard trim', 'دقن'), ('Haircut and beard', 'شعر ودقن')) AS v(name, name_ar)
 WHERE services.name = v.name;
