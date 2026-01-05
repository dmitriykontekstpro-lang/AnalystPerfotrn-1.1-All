-- ОПЦИОНАЛЬНО: GIN индекс для JSONB поля task_data
-- Выполняйте ТОЛЬКО если действительно нужен поиск по JSONB

CREATE INDEX IF NOT EXISTS idx_task_data 
ON telegram_messages USING GIN (task_data);
