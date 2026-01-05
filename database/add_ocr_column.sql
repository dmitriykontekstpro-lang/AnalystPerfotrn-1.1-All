-- Добавление колонки ocr_data для результатов распознавания медиа
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS ocr_data JSONB;

-- GIN индекс для поиска по JSON
CREATE INDEX IF NOT EXISTS idx_ocr_data 
ON telegram_messages USING GIN (ocr_data);

COMMENT ON COLUMN telegram_messages.ocr_data IS 
'Результат OCR анализа файлов: { has_table, table_data, text_content, csv_content }';
