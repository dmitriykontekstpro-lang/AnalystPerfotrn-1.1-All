-- Добавление столбца для хранения информации о пересылке сообщений

-- Добавление столбца для информации о пересылке (от кого переслано)
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS forwarded_from TEXT;

-- Комментарий к столбцу
COMMENT ON COLUMN telegram_messages.forwarded_from IS 'Имя пользователя, от которого переслано сообщение (если применимо)';

-- Создание индекса для быстрого поиска пересланных сообщений
CREATE INDEX IF NOT EXISTS idx_telegram_messages_forwarded 
ON telegram_messages(forwarded_from) 
WHERE forwarded_from IS NOT NULL;

-- Проверка добавления столбца
SELECT column_name, data_type, is_nullable
FROM information_schema.columns 
WHERE table_name = 'telegram_messages'
AND column_name = 'forwarded_from';
