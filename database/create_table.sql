-- Создание таблицы telegram_messages для Supabase Telegram Analyzer
-- Эта таблица хранит сообщения из Telegram с дополнительными полями для анализа

CREATE TABLE IF NOT EXISTS telegram_messages (
    -- Основные поля
    id BIGSERIAL PRIMARY KEY,
    message_text TEXT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sender_id TEXT,
    sender_name TEXT,
    media_type TEXT DEFAULT 'none',
    has_url BOOLEAN DEFAULT FALSE,
    
    -- Поля для обработанных данных (заполняются приложением)
    role TEXT,
    daily_cluster JSONB,
    weekly_cluster JSONB,
    content_types TEXT,
    
    -- Служебные поля
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Индексы для улучшения производительности
CREATE INDEX IF NOT EXISTS idx_telegram_messages_timestamp ON telegram_messages(timestamp);
CREATE INDEX IF NOT EXISTS idx_telegram_messages_sender_id ON telegram_messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_telegram_messages_role ON telegram_messages(role);

-- Триггер для автоматического обновления updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_telegram_messages_updated_at
    BEFORE UPDATE ON telegram_messages
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Комментарии к таблице и столбцам
COMMENT ON TABLE telegram_messages IS 'Таблица для хранения сообщений из Telegram';
COMMENT ON COLUMN telegram_messages.id IS 'Уникальный идентификатор сообщения';
COMMENT ON COLUMN telegram_messages.message_text IS 'Текст сообщения';
COMMENT ON COLUMN telegram_messages.timestamp IS 'Время отправки сообщения в Telegram';
COMMENT ON COLUMN telegram_messages.sender_id IS 'ID отправителя в Telegram';
COMMENT ON COLUMN telegram_messages.sender_name IS 'Имя отправителя';
COMMENT ON COLUMN telegram_messages.media_type IS 'Тип медиа (image, video, document, none)';
COMMENT ON COLUMN telegram_messages.has_url IS 'Флаг наличия URL в сообщении';
COMMENT ON COLUMN telegram_messages.role IS 'Роль отправителя (определяется автоматически)';
COMMENT ON COLUMN telegram_messages.daily_cluster IS 'JSON с кластером сообщений за день';
COMMENT ON COLUMN telegram_messages.weekly_cluster IS 'JSON с кластером сообщений за неделю';
COMMENT ON COLUMN telegram_messages.content_types IS 'Типы контента в формате text+image+url';
