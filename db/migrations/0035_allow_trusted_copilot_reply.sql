-- Allow trusted server-side owner/admin writes (recordPortalCopilotReply) to post ai_copilot replies
-- while still blocking non-agency omni_app sessions from impersonating agency_operator or ai_copilot.
create or replace function public.guard_chat_sender_role()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.sender_role = 'ai_copilot' and current_user <> 'omni_app' then
        return new;
    end if;
    if new.sender_role in ('agency_operator', 'ai_copilot') and not public.is_agency() then
        raise exception 'only agency sessions may post as %', new.sender_role;
    end if;
    return new;
end;
$function$;
