// Netlify Function: /api/sync
// Autentica cada pedido com Firebase Admin SDK (verifyIdToken) e isola os dados por decodedToken.uid.
// Variavel de ambiente obrigatoria no Netlify (marcada como Secret, Scope: Functions):
//   FIREBASE_SERVICE_ACCOUNT_JSON -> JSON completo da Service Account do Firebase.

const admin = require('firebase-admin');

function getAdminApp() {
  if (admin.apps.length > 0) {
    return admin.app();
  }

  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawSa) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON nao configurado nas variaveis de ambiente das Functions.');
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawSa);
  } catch (_) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON contem JSON invalido.');
  }

  return admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff'
  };

  if (event.httpMethod !== 'GET' && event.httpMethod !== 'PATCH') {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: 'Method Not Allowed' })
    };
  }

  // 1. Exigir Authorization: Bearer <Firebase ID Token>
  const authHeader = event.headers.authorization || event.headers.Authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ error: 'Unauthorized: Bearer token required' })
    };
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ error: 'Unauthorized: Empty token' })
    };
  }

  // 2. Verificar criptograficamente o ID Token com Firebase Admin SDK (incluindo revogacao)
  let decodedToken;
  try {
    getAdminApp();
    decodedToken = await admin.auth().verifyIdToken(idToken, true);
  } catch (err) {
    console.warn('Token verification failed:', err.code || err.message);
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ error: 'Unauthorized: Invalid or expired token' })
    };
  }

  // 3. Usar SEMPRE o uid extraido do token verificado — nunca confiar em uid enviado pelo cliente
  const uid = decodedToken.uid;
  const db = admin.firestore();
  const docRef = db.collection('users').doc(uid).collection('ascd_data').doc('sync');

  try {
    if (event.httpMethod === 'GET') {
      const snap = await docRef.get();
      if (!snap.exists) {
        return {
          statusCode: 404,
          headers,
          body: JSON.stringify({ error: 'Not Found' })
        };
      }
      const data = snap.data() || {};
      if (data.ownerUid && data.ownerUid !== uid) {
        return {
          statusCode: 403,
          headers,
          body: JSON.stringify({ error: 'Forbidden' })
        };
      }
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          payload: data.payload || '',
          updatedAt: data.updatedAt || null
        })
      };
    }

    // PATCH: validar tipo e tamanho antes de gravar no Firestore
    if (!event.body || event.body.length > 950000) {
      return {
        statusCode: 413,
        headers,
        body: JSON.stringify({ error: 'Payload too large' })
      };
    }

    let bodyObj;
    try {
      bodyObj = JSON.parse(event.body);
    } catch (_) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Invalid JSON body' })
      };
    }

    if (typeof bodyObj.payload !== 'string' || bodyObj.payload.length === 0 || bodyObj.payload.length > 900000) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Invalid payload field' })
      };
    }

    const updatedAt = new Date().toISOString();
    await docRef.set({
      ownerUid: uid,
      payload: bodyObj.payload,
      updatedAt
    }, { merge: false });

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ ok: true, updatedAt })
    };
  } catch (err) {
    console.error('Firestore operation error:', err.message);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Internal Server Error' })
    };
  }
};
