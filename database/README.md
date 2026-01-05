# Database Setup

## Добавление столбцов в существующую таблицу telegram_messages

### Шаг 1: Откройте SQL Editor в Supabase

1. Перейдите на [supabase.com](https://supabase.com)
2. Откройте ваш проект
3. Перейдите в раздел **SQL Editor**

### Шаг 2: Добавьте новые столбцы

Выполните SQL из файла [`add_columns.sql`](add_columns.sql):

```sql
-- Скопируйте и выполните весь SQL из файла add_columns.sql
```

Это добавит в вашу существующую таблицу:
- ✅ 4 новых столбца: `role`, `daily_cluster`, `weekly_cluster`, `content_types`
- ✅ Индекс для быстрого поиска по роли
- ✅ Комментарии к столбцам

### Шаг 3 (Опционально): Проверьте структуру

После выполнения миграции проверьте, что столбцы добавлены:

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns 
WHERE table_name = 'telegram_messages'
ORDER BY ordinal_position;
```

## Новые столбцы

Приложение добавляет следующие столбцы в вашу таблицу:

| Столбец | Тип | Описание | Заполняется |
|---------|-----|----------|-------------|
| `role` | TEXT | Роль пользователя | **Приложение** ✨ |
| `daily_cluster` | JSONB | Дневной кластер | **Приложение** ✨ |
| `weekly_cluster` | JSONB | Недельный кластер | **Приложение** ✨ |
| `content_types` | TEXT | Типы контента | **Приложение** ✨ |
| `forwarded_from` | TEXT | От кого переслано | Telegram |

### Существующие столбцы (должны уже быть в таблице)

| Столбец | Тип | Описание |
|---------|-----|----------|
| `id` | любой | ID сообщения |
| `message_text` | TEXT | Текст сообщения |
| `timestamp` | TIMESTAMPTZ | Время отправки |
| `sender_id` | TEXT | ID отправителя |
| `sender_name` | TEXT | Имя отправителя |
| `media_type` | TEXT | Тип медиа |
| `has_url` | BOOLEAN | Есть ли URL |

## Проверка таблицы

После создания таблицы выполните:

```sql
-- Проверка структуры
SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'telegram_messages';

-- Проверка данных (если добавили sample_data)
SELECT * FROM telegram_messages LIMIT 5;
```

## Row Level Security (RLS)

По умолчанию RLS включен в Supabase. Если нужно разрешить доступ:

```sql
-- Разрешить чтение всем
CREATE POLICY "Allow public read access" ON telegram_messages
    FOR SELECT USING (true);

-- Разрешить запись всем (для разработки)
CREATE POLICY "Allow public insert access" ON telegram_messages
    FOR INSERT WITH CHECK (true);

-- Разрешить обновление всем (для работы приложения)
CREATE POLICY "Allow public update access" ON telegram_messages
    FOR UPDATE USING (true);
```

⚠️ **Внимание**: Для продакшена настройте более безопасные политики!

## Готово!

После создания таблицы приложение готово к работе. Просто запустите:

```bash
npm start
```

Приложение автоматически подключится к Supabase и начнет работу с таблицей `telegram_messages`.
