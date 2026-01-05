-- МИГРАЦИЯ 2: Добавление индексов
-- Выполните ПОСЛЕ успешного выполнения STEP 1

-- B-tree индексы для TEXT полей
CREATE INDEX IF NOT EXISTS idx_message_type 
ON telegram_messages(message_type);

CREATE INDEX IF NOT EXISTS idx_task_id 
ON telegram_messages(task_id);

CREATE INDEX IF NOT EXISTS idx_relationship_type 
ON telegram_messages(relationship_type);

-- GIN индекс для JSONB поля
CREATE INDEX IF NOT EXISTS idx_task_data 
ON telegram_messages USING GIN (task_data);
