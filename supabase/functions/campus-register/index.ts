import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});
const signupWindows = new Map<string, { startedAt: number; count: number }>();
const classCatalogWindows = new Map<string, { startedAt: number; count: number }>();
function registrationRateLimited(req: Request) {
  const forwarded = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const key = forwarded || 'unknown-client';
  const now = Date.now();
  let window = signupWindows.get(key);
  const windowMs = 15 * 60_000;
  if (!window || now - window.startedAt >= windowMs) {
    if (!window && signupWindows.size >= 10_000) {
      for (const [candidate, item] of signupWindows) if (now - item.startedAt >= windowMs) signupWindows.delete(candidate);
      if (signupWindows.size >= 10_000) return true;
    }
    window = { startedAt: now, count: 0 };
    signupWindows.set(key, window);
  }
  if (window.count >= 5) return true;
  window.count++;
  return false;
}
function classCatalogRateLimited(req: Request) {
  const forwarded = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const key = forwarded || 'unknown-client';
  const now = Date.now();
  let window = classCatalogWindows.get(key);
  const windowMs = 15 * 60_000;
  if (!window || now - window.startedAt >= windowMs) {
    if (!window && classCatalogWindows.size >= 10_000) {
      for (const [candidate, item] of classCatalogWindows) if (now - item.startedAt >= windowMs) classCatalogWindows.delete(candidate);
      if (classCatalogWindows.size >= 10_000) return true;
    }
    window = { startedAt: now, count: 0 };
    classCatalogWindows.set(key, window);
  }
  if (window.count >= 40) return true;
  window.count++;
  return false;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Use POST to register a campus account.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json({ error: 'Campus registration is not configured on the server.' }, 503);

  try {
    const body = await req.json();
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    if (body.action === 'list-classes') {
      if (classCatalogRateLimited(req)) return json({ error: 'Too many class-list requests. Please wait a little and try again.' }, 429);
      const campusCode = String(body.campus_code || '').trim().toUpperCase();
      const branchId = String(body.branch_id || '');
      const sessionId = String(body.session_id || '');
      if (!campusCode || !/^[0-9a-f-]{36}$/i.test(branchId) || !/^[0-9a-f-]{36}$/i.test(sessionId)) return json({ error: 'Choose a valid campus, session and branch.' }, 400);
      const { data: campus, error: campusError } = await admin.from('campuses').select('id').eq('campus_code', campusCode).eq('is_active', true).maybeSingle();
      if (campusError) throw campusError;
      if (!campus) return json({ error: 'Campus ID not found or inactive.' }, 404);
      const [branchResult, sessionResult, pairResult] = await Promise.all([
        admin.from('branches').select('id').eq('id', branchId).eq('campus_id', campus.id).eq('is_active', true).maybeSingle(),
        admin.from('academic_sessions').select('id').eq('id', sessionId).eq('campus_id', campus.id).eq('is_active', true).maybeSingle(),
        admin.from('session_branches').select('branch_id').eq('campus_id', campus.id).eq('branch_id', branchId).eq('session_id', sessionId).maybeSingle(),
      ]);
      for (const result of [branchResult, sessionResult, pairResult]) if (result.error) throw result.error;
      if (!branchResult.data || !sessionResult.data || !pairResult.data) return json({ error: 'That branch is not active in the selected academic session.' }, 400);
      const { data: classes, error: classesError } = await admin.from('classes').select('id,code,name,term')
        .eq('branch_id', branchId).eq('academic_session_id', sessionId).eq('is_archived', false).order('code');
      if (classesError) throw classesError;
      return json({ classes: classes || [] });
    }
    if (registrationRateLimited(req)) return json({ error: 'Too many account requests from this network. Please wait 15 minutes and try again.' }, 429);
    const role = body.role;
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.full_name || '').trim();
    const campusCode = String(body.campus_code || '').trim().toUpperCase();
    const collegeRegistrationNumber = String(body.college_registration_number || '').trim().toUpperCase();
    const collegeRollNumber = String(body.college_roll_number || '').trim().toUpperCase();
    if (!['teacher', 'student'].includes(role)) return json({ error: 'Only teacher and student accounts use this registration route.' }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 8 || password.length > 128 || !fullName || fullName.length > 120 || !campusCode || campusCode.length > 32) return json({ error: 'Enter a valid email, a password of 8–128 characters, a name up to 120 characters, and a Campus ID.' }, 400);
    if (!String(body.mobile || '').trim()) return json({ error: 'Enter a contact number for your campus profile.' }, 400);
    if (role === 'student' && (collegeRegistrationNumber.length < 2 || collegeRegistrationNumber.length > 80)) return json({ error: 'Enter the registration number issued to you by your college (2–80 characters).' }, 400);
    if (role === 'student' && (collegeRollNumber.length < 1 || collegeRollNumber.length > 80)) return json({ error: 'Enter your roll number issued by your college (1–80 characters).' }, 400);
    if (role === 'student' && !String(body.address || '').trim()) return json({ error: 'Enter your residential address.' }, 400);
    if (role === 'teacher' && (!String(body.department || '').trim() || !String(body.job_title || '').trim())) return json({ error: 'Enter your department and job role or designation.' }, 400);
    for (const field of ['mobile','gender','department','job_title','address','guardian_name','guardian_mobile','emergency_contact_name','emergency_contact_mobile']) {
      if (body[field] != null && String(body[field]).length > 240) return json({ error: 'One of the optional profile fields is too long.' }, 400);
    }

    const { data: campus, error: campusError } = await admin.from('campuses')
      .select('id,campus_code').eq('campus_code', campusCode).eq('is_active', true).maybeSingle();
    if (campusError) throw campusError;
    if (!campus) return json({ error: 'Campus ID not found or inactive. Check with your campus admin.' }, 404);

    if (role === 'student') {
      const { data: duplicate, error: duplicateError } = await admin.from('campus_enrollments')
        .select('id').eq('campus_id', campus.id).eq('college_registration_number', collegeRegistrationNumber).maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) return json({ error: 'This college registration number is already registered in this campus. Check the number or contact your campus admin.' }, 409);
    }

    const branchId = body.branch_id ? String(body.branch_id) : null;
    const sessionId = body.session_id ? String(body.session_id) : null;
    const classId = body.class_id ? String(body.class_id) : null;
    if (role === 'student') {
      if (!branchId || !sessionId) return json({ error: 'Choose an academic session and branch.' }, 400);
      const [branchResult, sessionResult] = await Promise.all([
        admin.from('branches').select('id').eq('id', branchId).eq('campus_id', campus.id).eq('is_active', true).maybeSingle(),
        admin.from('academic_sessions').select('id').eq('id', sessionId).eq('campus_id', campus.id).eq('is_active', true).maybeSingle(),
      ]);
      if (branchResult.error) throw branchResult.error;
      if (sessionResult.error) throw sessionResult.error;
      if (!branchResult.data || !sessionResult.data) return json({ error: 'Selected branch or academic session does not belong to this campus.' }, 400);
      const { data: sessionBranch, error: pairError } = await admin.from('session_branches')
        .select('branch_id').eq('campus_id', campus.id).eq('branch_id', branchId).eq('session_id', sessionId).maybeSingle();
      if (pairError) throw pairError;
      if (!sessionBranch) return json({ error: 'That branch is not offered in the selected academic session. Choose a matching session and branch.' }, 400);
      if (classId) {
        if (!/^[0-9a-f-]{36}$/i.test(classId)) return json({ error: 'Choose a valid class in that branch and session.' }, 400);
        const { data: selectedClass, error: classError } = await admin.from('classes').select('id')
          .eq('id', classId).eq('branch_id', branchId).eq('academic_session_id', sessionId).eq('is_archived', false).maybeSingle();
        if (classError) throw classError;
        if (!selectedClass) return json({ error: 'The selected class is not active in that branch and session. Refresh the class list and choose again.' }, 400);
      }
      const { data: duplicateRoll, error: duplicateRollError } = await admin.from('campus_enrollments')
        .select('id').eq('campus_id', campus.id).eq('branch_id', branchId).eq('session_id', sessionId)
        .eq('college_roll_number', collegeRollNumber).maybeSingle();
      if (duplicateRollError) throw duplicateRollError;
      if (duplicateRoll) return json({ error: 'This roll number is already registered for that branch and session. Check the number or contact your campus admin.' }, 409);
    }

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        requested_role: role,
        full_name: fullName,
        mobile: body.mobile || null,
        gender: body.gender || null,
        campus_code: campus.campus_code,
        branch_id: branchId,
        session_id: sessionId,
        college_registration_number: role === 'student' ? collegeRegistrationNumber : null,
        college_roll_number: role === 'student' ? collegeRollNumber : null,
        department: body.department || null,
        job_title: body.job_title || null,
        address: body.address || null,
        guardian_name: body.guardian_name || null,
        guardian_mobile: body.guardian_mobile || null,
        emergency_contact_name: body.emergency_contact_name || null,
        emergency_contact_mobile: body.emergency_contact_mobile || null,
      },
    });
    if (error) return json({ error: error.message }, 400);
    const { error: profileError } = await admin.from('profiles')
      .update({ job_title: role === 'teacher' ? String(body.job_title || '').trim() || null : null })
      .eq('id', data.user.id);
    if (profileError) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw profileError;
    }
    if (role === 'teacher') {
      // Keep the campus approval queue reliable even if the Auth enrollment
      // trigger was missed during an earlier partial schema setup.
      const { error: enrollmentError } = await admin.from('campus_enrollments').upsert({
        campus_id: campus.id,
        user_id: data.user.id,
        status: 'pending',
      }, { onConflict: 'campus_id,user_id', ignoreDuplicates: true });
      if (enrollmentError) {
        await admin.auth.admin.deleteUser(data.user.id);
        throw enrollmentError;
      }
    } else {
      const { data: enrollment, error: registrationError } = await admin.from('campus_enrollments')
        .update({ college_registration_number: collegeRegistrationNumber, college_roll_number: collegeRollNumber })
        .eq('campus_id', campus.id).eq('user_id', data.user.id).select('id').maybeSingle();
      if (registrationError || !enrollment) {
        await admin.auth.admin.deleteUser(data.user.id);
        if (registrationError?.code === '23505') return json({ error: 'This college registration number or roll number is already registered. Check the numbers or contact your campus admin.' }, 409);
        throw registrationError || new Error('Could not save your college registration number.');
      }
      if (classId) {
        const { error: classRequestError } = await admin.from('class_memberships').insert({
          class_id: classId,
          student_id: data.user.id,
          registration_number: collegeRegistrationNumber,
          status: 'pending',
        });
        if (classRequestError) {
          await admin.auth.admin.deleteUser(data.user.id);
          if (classRequestError.code === '23505') return json({ error: 'This student already has a request for that class.' }, 409);
          throw classRequestError;
        }
      }
    }
    return json({ ok: true, role, user_id: data.user.id, message: role === 'teacher'
      ? 'Account created. The campus admin must approve the teacher account.'
      : classId
        ? 'Account created. The campus admin must approve your enrollment and a class teacher or campus admin must approve your class request.'
        : 'Account created. The campus admin must approve your enrollment.' });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Could not create this account.' }, 500);
  }
});
