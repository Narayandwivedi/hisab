import { createContext, useContext, useEffect, useState } from 'react';
import api from '../utils/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/users/current')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (loginId, password) => {
    const res = await api.post('/users/login', { login: loginId, password });
    setUser(res.user);
  };

  const register = async (data) => {
    // The account is created but not signed in: the Login page asks for the password next
    return api.post('/users/register', data);
  };

  const logout = async () => {
    setUser(null);
    await api.post('/users/logout').catch(() => {});
  };

  const updateProfile = async (data) => {
    const res = await api.patch('/users/current', data);
    setUser(res.user);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
