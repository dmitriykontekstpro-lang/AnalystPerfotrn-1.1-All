-- 1. Убеждаемся, что бакет 'reports' существует и публичен
INSERT INTO storage.buckets (id, name, public)
VALUES ('reports', 'reports', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- 2. Создаем политику доступа (разрешаем ВСЁ: чтение, запись, обновление) для этого бакета
-- Сначала удалим, если вдруг было что-то старое, чтобы не было конфликта имен
DROP POLICY IF EXISTS "Allow All Access to Reports" ON storage.objects;

CREATE POLICY "Allow All Access to Reports"
ON storage.objects FOR ALL
USING ( bucket_id = 'reports' )
WITH CHECK ( bucket_id = 'reports' );

-- Важно: После запуска перезагрузите приложение, чтобы оно смогло записать файл.
