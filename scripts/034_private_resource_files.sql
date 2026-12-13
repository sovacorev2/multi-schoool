-- 034: Resource Centre files are no longer open to anyone with the link
--
-- RUN THIS ONLY AFTER the release that contains it is live AND checked: the
-- older site opens files through the public link this closes. Safe to run
-- more than once. No file or record is changed or deleted.
-- Undo: scripts/034_rollback_private_resource_files.sql
--
-- The site now hands a logged-in admin a link that works for five minutes.

UPDATE storage.buckets SET public = false WHERE id = 'resources';
DROP POLICY IF EXISTS "resources_public_read" ON storage.objects;

-- Check. Expect: false, 0.
SELECT (SELECT public FROM storage.buckets WHERE id = 'resources') AS files_are_public,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
         AND cmd IN ('SELECT', 'ALL') AND coalesce(qual, '') LIKE '%resources%') AS public_read_rules;
