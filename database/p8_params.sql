ALTER TABLE kbit_studio_projects ADD COLUMN site_params LONGTEXT NULL;
-- 项目参数 JSON：{ totalArea, floors, bedrooms, bathrooms, cars, siteArea, lotW, lotH, levelDrop, datum, minLevel, maxLevel, setbacks }
-- 可选：显式写入后覆盖自动解析结果
