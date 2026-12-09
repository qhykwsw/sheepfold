-- 发布时间不晚于发现时间：修正入库规则生效前收下的条目（巨潮资讯给的是次日的披露日期）
UPDATE "items" SET "published_at" = "discovered_at" WHERE "published_at" > "discovered_at";
