-- Undo 034: Resource Centre files open to anyone with the link again.
UPDATE storage.buckets SET public = true WHERE id = 'resources';
DROP POLICY IF EXISTS "resources_public_read" ON storage.objects;
CREATE POLICY "resources_public_read" ON storage.objects FOR SELECT USING (bucket_id = 'resources');
