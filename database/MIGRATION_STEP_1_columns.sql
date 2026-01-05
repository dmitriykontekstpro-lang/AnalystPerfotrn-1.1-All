-- МИГРАЦИЯ 1: Добавление колонок (БЕЗ ИНДЕКСОВ)
-- Выполните сначала этот скрипт

ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS message_type TEXT;

ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS task_id TEXT;

ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS relationship_type TEXT;

ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS task_data JSONB;
