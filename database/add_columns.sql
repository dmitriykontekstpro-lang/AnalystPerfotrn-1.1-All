-- Добавление новых столбцов в существующую таблицу telegram_messages
-- Эти столбцы будут заполняться приложением Supabase Telegram Analyzer

-- Добавление столбца для роли пользователя
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS role TEXT;

-- Добавление столбца для дневного кластера (JSON)
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS daily_cluster JSONB;

-- Добавление столбца для недельного кластера (JSON)
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS weekly_cluster JSONB;

-- Добавление столбца для типов контента
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS content_types TEXT;

-- Добавление столбца для информации о пересылке (от кого переслано)
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS forwarded_from TEXT;

-- Создание индекса для быстрого поиска по роли
CREATE INDEX IF NOT EXISTS idx_telegram_messages_role ON telegram_messages(role);

-- Создание индекса для быстрого поиска пересланных сообщений
CREATE INDEX IF NOT EXISTS idx_telegram_messages_forwarded 
ON telegram_messages(forwarded_from) 
WHERE forwarded_from IS NOT NULL;

-- Комментарии к новым столбцам
COMMENT ON COLUMN telegram_messages.role IS 'Роль отправителя (определяется автоматически приложением)';
COMMENT ON COLUMN telegram_messages.daily_cluster IS 'JSON с кластером сообщений за день';
COMMENT ON COLUMN telegram_messages.weekly_cluster IS 'JSON с кластером сообщений за неделю (Monday-Sunday)';
COMMENT ON COLUMN telegram_messages.content_types IS 'Типы контента в формате text+image+url';
COMMENT ON COLUMN telegram_messages.forwarded_from IS 'Имя пользователя, от которого переслано сообщение (если применимо)';

-- Проверка добавления столбцов
SELECT column_name, data_type, is_nullable
FROM information_schema.columns 
WHERE table_name = 'telegram_messages'
AND column_name IN ('role', 'daily_cluster', 'weekly_cluster', 'content_types', 'forwarded_from');
