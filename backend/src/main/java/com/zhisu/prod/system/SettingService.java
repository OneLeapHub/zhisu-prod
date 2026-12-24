package com.zhisu.prod.system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class SettingService {
    private final SystemSettingMapper mapper;

    public String get(String key, String defaultValue) {
        SystemSetting s = mapper.selectOne(Wrappers.<SystemSetting>lambdaQuery().eq(SystemSetting::getSettingKey, key));
        return s == null || s.getSettingValue() == null ? defaultValue : s.getSettingValue();
    }

    public void put(String key, String value, String description) {
        SystemSetting s = mapper.selectOne(Wrappers.<SystemSetting>lambdaQuery().eq(SystemSetting::getSettingKey, key));
        if (s == null) {
            s = new SystemSetting();
            s.setSettingKey(key);
            s.setSettingValue(value);
            s.setDescription(description);
            mapper.insert(s);
        } else {
            s.setSettingValue(value);
            mapper.updateById(s);
        }
    }

    public Map<String, String> all() {
        Map<String, String> map = new HashMap<>();
        List<SystemSetting> list = mapper.selectList(null);
        for (SystemSetting s : list) {
            map.put(s.getSettingKey(), s.getSettingValue());
        }
        return map;
    }
}