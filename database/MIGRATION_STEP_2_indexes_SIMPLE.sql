-- МИГРАЦИЯ 2: Добавление B-tree индексов для TEXT полей
-- GIN индекс для JSONB создадим отдельно если понадобится

CREATE INDEX IF NOT EXISTS idx_message_type 
ON telegram_messages(message_type);

CREATE INDEX IF NOT EXISTS idx_task_id 
ON telegram_messages(task_id);

CREATE INDEX IF NOT EXISTS idx_relationship_type 
ON telegram_messages(relationship_type);
